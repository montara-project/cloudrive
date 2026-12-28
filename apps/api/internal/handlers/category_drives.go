package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"slices"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

func fullGoogleRoot(a accountWithProvider) bool {
	var cfg struct {
		Root string `json:"root_folder_id"`
	}
	return a.Provider.Slug == "google_drive" && (len(a.Settings) == 0 || json.Unmarshal(a.Settings, &cfg) == nil) && (cfg.Root == "" || cfg.Root == "root")
}

func categoryEntrySource(f *DriveEntry, a accountWithProvider, st categoryState) bool {
	if a.Provider.Slug != "google_drive" {
		return !f.Unlinked && f.Source == ""
	}
	f.DriveName = ""
	if f.Source == "" && !f.Unlinked {
		f.Source = "my_drive"
	}
	if f.Source == "my_drive" {
		return st.DriveID == "" && !f.Unlinked && (f.DriveID == "" || !fullGoogleRoot(a))
	}
	if !fullGoogleRoot(a) {
		return false
	}
	f.ReadOnly, f.Unlinked, f.Prefix = true, true, ""
	if st.DriveID != "" {
		return f.Source == "shared_drive" && f.DriveID == st.DriveID
	}
	return (f.Source == "shared_with_me" || f.Source == "unlinked") && !slices.Contains(st.Members, f.DriveID)
}

// One account revision fences all sources, including changes to membership
// between selecting a page and publishing its contents.
func (s postgresCategories) nextGoogle(ctx context.Context, a accountWithProvider, st categoryState) (categoryState, error) {
	st.Scheduled = true
	if st.Revision == 0 {
		st.Discovery = true
		return st, nil
	}
	// Honor the longest outstanding account quota even when another
	// replica, a watch wake or a manual control brings a sibling forward.
	var stream string
	err := s.db.QueryRowContext(ctx, `WITH discovery AS (
 SELECT indexed,failure FROM category_drive_scans WHERE account_id=$1 AND drive_id=''
 ), candidates AS (
 SELECT 'user' AS stream,'' AS drive_id,next_at FROM category_scans WHERE account_id=$1 AND EXISTS(SELECT FROM discovery WHERE indexed OR failure<>'')
 UNION ALL
 SELECT 'drive',drive_id,next_at FROM category_drive_scans WHERE account_id=$1 AND (drive_id='' OR EXISTS(SELECT FROM discovery WHERE indexed))
 UNION ALL
 SELECT 'drive','',CASE WHEN failure='denied' THEN next_at ELSE now() END FROM category_scans WHERE account_id=$1 AND NOT EXISTS(SELECT FROM discovery)
 )
 SELECT stream,drive_id,greatest(next_at,
 (SELECT next_at FROM category_scans WHERE account_id=$1 AND failure='quota'),
 (SELECT max(next_at) FROM category_drive_scans WHERE account_id=$1 AND failure='quota'))
 FROM candidates ORDER BY next_at,drive_id LIMIT 1`, a.ID).Scan(&stream, &st.DriveID, &st.Due)
	if err != nil {
		return st, err
	}
	if stream == "user" {
		if time.Until(st.Due) > 0 {
			return st, nil
		}
		rows, err := s.db.QueryContext(ctx, "SELECT drive_id FROM category_drive_scans WHERE account_id=$1 AND drive_id<>''", a.ID)
		if err != nil {
			return st, err
		}
		defer rows.Close()
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				return st, err
			}
			st.Members = append(st.Members, id)
		}
		return st, rows.Err()
	}
	st.Discovery = st.DriveID == ""
	st.Checkpoint = nil
	st.Generation = uuid.Nil
	st.Indexed = false
	st.Failure = ""
	err = s.db.QueryRowContext(ctx, `SELECT generation,checkpoint,indexed,failure,updated_at FROM category_drive_scans WHERE account_id=$1 AND drive_id=$2`, a.ID, st.DriveID).Scan(&st.Generation, &st.Checkpoint, &st.Indexed, &st.Failure, &st.UpdatedAt)
	if err == sql.ErrNoRows && st.Discovery {
		err = nil
	}
	return st, err
}

func scanDue(b categoryBatch) time.Time {
	if b.After.IsZero() {
		return time.Now()
	}
	return b.After
}

// An identical checkpoint keeps its stored TOAST value instead of a rewrite.
func saveCategoryScan(ctx context.Context, tx *sql.Tx, id uuid.UUID, st categoryState, b categoryBatch) error {
	indexed := !b.Reset && !b.Restart && (st.Indexed || b.Complete)
	if st.DriveID != "" {
		if _, err := tx.ExecContext(ctx, `UPDATE category_scans SET revision=revision+1 WHERE account_id=$1`, id); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `UPDATE category_drive_scans SET requested=requested AND NOT $9,generation=$3,checkpoint=CASE WHEN checkpoint=$4 THEN checkpoint ELSE $4 END,indexed=$5,failure=$6,updated_at=now(),next_at=$7,page_token=$8 WHERE account_id=$1 AND drive_id=$2`, id, st.DriveID, b.Generation, b.Checkpoint, indexed, b.Failure, scanDue(b), b.Watermark, b.terminal())
		return err
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO category_scans(account_id,revision,generation,checkpoint,indexed,partial,failure,next_at,page_token)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(account_id) DO UPDATE SET revision=excluded.revision,requested=category_scans.requested AND NOT $10,
 generation=excluded.generation,checkpoint=CASE WHEN category_scans.checkpoint=excluded.checkpoint THEN category_scans.checkpoint ELSE excluded.checkpoint END,indexed=excluded.indexed,
 partial=excluded.partial,failure=excluded.failure,updated_at=now(),next_at=excluded.next_at,page_token=excluded.page_token`, id, st.Revision+1, b.Generation, b.Checkpoint, indexed, b.Partial || b.Excluded, b.Failure, scanDue(b), b.Watermark, b.terminal())
	if err != nil {
		return err
	}
	if b.DrivesChanged || len(b.RemovedDrives) > 0 {
		if _, err := tx.ExecContext(ctx, "UPDATE category_drive_scans SET next_at=now() WHERE account_id=$1 AND drive_id='' AND failure=''", id); err != nil {
			return err
		}
		return retireDrives(ctx, tx, id, b.RemovedDrives)
	}
	return nil
}

func restartUser(ctx context.Context, tx *sql.Tx, id uuid.UUID) error {
	_, err := tx.ExecContext(ctx, `UPDATE category_scans SET checkpoint=NULL,page_token='',indexed=false,next_at=CASE WHEN failure='quota' THEN next_at ELSE now() END WHERE account_id=$1`, id)
	return err
}

func retireDrives(ctx context.Context, tx *sql.Tx, id uuid.UUID, ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM category_access x USING category_paths h
 WHERE x.account_id=$1 AND h.id=x.path_id AND (x.scan_drive=ANY($2::text[]) OR h.entry->>'drive_id'=ANY($2))`, id, ids); err != nil {
		return err
	}
	result, err := tx.ExecContext(ctx, `DELETE FROM category_drive_scans WHERE account_id=$1 AND drive_id<>'' AND drive_id=ANY($2::text[])`, id, ids)
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err != nil || n == 0 {
		return err
	}
	return restartUser(ctx, tx, id)
}

func discoverDrives(ctx context.Context, tx *sql.Tx, id uuid.UUID, st categoryState, b categoryBatch) error {
	if _, err := tx.ExecContext(ctx, `INSERT INTO category_scans(account_id,revision,generation,indexed,failure,partial)
 VALUES($1,1,gen_random_uuid(),false,'',false) ON CONFLICT(account_id) DO UPDATE SET revision=category_scans.revision+1`, id); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO category_drive_scans(account_id,drive_id,generation,checkpoint,indexed,failure,next_at)
 VALUES($1,'',$2,$3,$4,$5,$6) ON CONFLICT(account_id,drive_id) DO UPDATE SET requested=category_drive_scans.requested AND NOT $7,generation=excluded.generation,checkpoint=excluded.checkpoint,indexed=excluded.indexed,failure=excluded.failure,next_at=excluded.next_at,updated_at=now()`, id, b.Generation, b.Checkpoint, st.Indexed || b.Complete, b.Failure, scanDue(b), b.terminal()); err != nil {
		return err
	}
	if len(b.Drives) > 0 {
		names := map[string]string{}
		for _, d := range b.Drives {
			if d.ID == "" || d.Name == "" {
				return connectors.ErrInvalidPath
			}
			names[d.ID] = d.Name
		}
		payload, err := json.Marshal(names)
		if err != nil {
			return err
		}
		var added bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM jsonb_object_keys($2::jsonb) k WHERE NOT EXISTS(SELECT FROM category_drive_scans WHERE account_id=$1 AND drive_id=k))`, id, payload).Scan(&added); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO category_drive_scans(account_id,drive_id,drive_name,seen)
 SELECT $1,key,value,$2 FROM jsonb_each_text($3::jsonb)
 ON CONFLICT(account_id,drive_id) DO UPDATE SET drive_name=excluded.drive_name,seen=excluded.seen`, id, b.Generation, payload); err != nil {
			return err
		}
		if added {
			if _, err := tx.ExecContext(ctx, `DELETE FROM category_access x USING category_paths h
 WHERE x.account_id=$1 AND x.scan_drive='' AND h.id=x.path_id AND $2::jsonb ? (h.entry->>'drive_id')`, id, payload); err != nil {
				return err
			}
			if err := restartUser(ctx, tx, id); err != nil {
				return err
			}
		}
	}
	if !b.Complete {
		return nil
	}
	rows, err := tx.QueryContext(ctx, "SELECT drive_id FROM category_drive_scans WHERE account_id=$1 AND drive_id<>'' AND seen IS DISTINCT FROM $2", id, b.Generation)
	if err != nil {
		return err
	}
	defer rows.Close()
	var removed []string
	for rows.Next() {
		var drive string
		if err := rows.Scan(&drive); err != nil {
			return err
		}
		removed = append(removed, drive)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	return retireDrives(ctx, tx, id, removed)
}
