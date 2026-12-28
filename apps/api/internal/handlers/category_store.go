package handlers

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"time"

	"cloudrive/api/internal/lib/connectors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Accounts returns active accounts sorted by ID, all workspaces, WorkspaceID and Settings populated.
// Always Read before page, use returned state unchanged for Write/Invalidate CAS.
// Scope changes on configuration/root/external identity/provider change. Stale writes fail.
// Write atomic. Full scans reuse Generation uuid.New() across pages, delete unseen only on Complete.
// Delta true upserts by Google ID and removes Removed IDs; no cleanup. Checkpoint opaque, persisted
// verbatim even on Complete. Read returns zero state for new account except Scope.
// Partial true reports incomplete coverage, Complete must be false on incomplete full scan.
// Invalidate deletes indexed rows and persists a denied marker. Both mutations require current state.
type categoryAccount struct {
	accountWithProvider
	epoch   uuid.UUID
	control int64
	indexed bool
	wake    bool
}

type categoryStore interface {
	Accounts(context.Context) ([]categoryAccount, error)
	Read(context.Context, accountWithProvider) (categoryState, error)
	Write(context.Context, accountWithProvider, categoryState, categoryBatch) error
	Invalidate(context.Context, accountWithProvider, categoryState) error
}
type categoryState struct {
	Discovery, Scheduled bool
	DriveID              string
	Members              []string
	Due                  time.Time
	Failure              string
	Scope                string
	Revision             int64
	Control              int64
	Paused               bool
	Generation           uuid.UUID
	Checkpoint           []byte
	Indexed              bool
	Partial              bool
	UpdatedAt            time.Time
}
type categoryBatch struct {
	Drives        []connectors.GoogleDriveSource
	DrivesChanged bool
	RemovedDrives []string
	After         time.Time
	Watermark     string
	Restart       bool
	// A terminal exclusion is safe to sweep. Partial instead blocks a full sweep.
	Excluded   bool
	DropPrefix string // path listings only, never set for Google
	Pages      int

	Failure                  string
	Reset                    bool
	Generation               uuid.UUID
	Checkpoint               []byte
	Files                    []DriveEntry
	Removed                  []string
	Complete, Delta, Partial bool
}

type postgresCategories struct{ db *sql.DB }

func newCategoryStore(db *sql.DB) categoryStore { return postgresCategories{db} }

// notVirtualBlob hides rows stored under a managed pool file name. It must
// match connectors.IsVirtualBlob. The substring test spares other rows the regex.
func notVirtualBlob(name string) string {
	return ` (strpos(lower(` + name + `),'cloudrive-')=0 OR ` + name + ` !~* '(^|[/\\])cloudrive-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[. ]*([/\\]|$)') `
}

const activeCategoryAccount = `a.status='active' AND a.deleted_at IS NULL AND p.is_active AND p.deleted_at IS NULL`

const categorySources = `
FROM storage_accounts a JOIN providers p ON p.id=a.provider_id
JOIN workspaces w ON w.id=a.workspace_id
WHERE ` + activeCategoryAccount + ` AND w.deleted_at IS NULL`

func (s postgresCategories) Accounts(ctx context.Context) ([]categoryAccount, error) {
	// Unmapped rows are unreadable, so a failed cleanup can wait for the
	// next poll and must not stop scanning.
	if _, err := s.db.ExecContext(ctx, "SELECT collect_category_objects(10000),collect_category_paths(10000)"); err != nil {
		slog.Warn("category cleanup failed", "error", err)
	}
	rows, err := s.db.QueryContext(ctx, `WITH wakes AS (DELETE FROM category_watch_wakes RETURNING account_id,drive_id),
 wake_user AS (UPDATE category_scans s SET next_at=now() FROM wakes w
 WHERE EXISTS(SELECT FROM storage_accounts a WHERE a.id=w.account_id AND NOT a.category_paused) AND w.drive_id='' AND w.account_id=s.account_id AND s.failure='' AND s.indexed AND s.page_token<>''),
 wake_drive AS (UPDATE category_drive_scans d SET next_at=now() FROM wakes w
 WHERE EXISTS(SELECT FROM storage_accounts a WHERE a.id=w.account_id AND NOT a.category_paused) AND (d.account_id,d.drive_id)=(w.account_id,w.drive_id) AND d.failure='' AND d.indexed)
 SELECT a.id,a.workspace_id,a.provider_id,a.external_account_id,a.display_name,a.account_email,
 COALESCE(a.settings,'{}'),p.slug,p.protocol,a.category_epoch,a.category_control,EXISTS(SELECT FROM category_scans s WHERE s.account_id=a.id AND s.indexed),EXISTS(SELECT FROM wakes WHERE account_id=a.id) `+categorySources+" AND NOT a.category_paused ORDER BY a.id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var accounts []categoryAccount
	for rows.Next() {
		var a categoryAccount
		var settings []byte
		if err := rows.Scan(&a.ID, &a.WorkspaceID, &a.ProviderID, &a.ExternalAccountID, &a.DisplayName, &a.AccountEmail, &settings, &a.Provider.Slug, &a.Provider.Protocol, &a.epoch, &a.control, &a.indexed, &a.wake); err != nil {
			return nil, err
		}
		a.Settings = settings
		accounts = append(accounts, a)
	}
	return accounts, rows.Err()
}

const currentCategorySource = categorySources + `
 AND a.id=$1 AND a.workspace_id=$2 AND a.provider_id=$3 AND a.external_account_id=$4
 AND COALESCE(a.settings,'{}')=$5::jsonb AND p.slug=$6 AND p.protocol=$7`

func categoryArgs(a accountWithProvider) []any {
	return []any{a.ID, a.WorkspaceID, a.ProviderID, a.ExternalAccountID, string(a.Settings), a.Provider.Slug, a.Provider.Protocol}
}

func (s postgresCategories) Read(ctx context.Context, a accountWithProvider) (categoryState, error) {
	var st categoryState
	var updated sql.NullTime
	err := s.db.QueryRowContext(ctx, `SELECT src.category_epoch,COALESCE(revision,0),generation,checkpoint,
 COALESCE(indexed,false),COALESCE(partial,false),COALESCE(failure,''),updated_at,src.category_control,src.category_paused,COALESCE(next_at,now())
 FROM (SELECT a.id,a.category_epoch,a.category_control,a.category_paused `+currentCategorySource+`) src
 LEFT JOIN category_scans ON account_id=src.id`, categoryArgs(a)...).Scan(&st.Scope, &st.Revision, &st.Generation, &st.Checkpoint, &st.Indexed, &st.Partial, &st.Failure, &updated, &st.Control, &st.Paused, &st.Due)
	st.UpdatedAt = updated.Time
	return st, err
}

var errCategoryChanged = errors.New("category source or checkpoint changed")

// Serialize publishers per account. Check revision in a second statement
// after acquiring the lock so a waiting writer sees the winner's commit.
func (s postgresCategories) publish(ctx context.Context, a accountWithProvider, st categoryState, terminal bool, apply func(*sql.Tx) error) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var epoch string
	var control int64
	var paused bool
	if err = tx.QueryRowContext(ctx, "SELECT a.category_epoch,a.category_control,a.category_paused "+currentCategorySource+" FOR UPDATE OF a", categoryArgs(a)...).Scan(&epoch, &control, &paused); err != nil {
		return err
	}
	if paused || control != st.Control || epoch != st.Scope {
		return errCategoryChanged
	}
	var rev int64
	if err = tx.QueryRowContext(ctx, `SELECT COALESCE((SELECT revision FROM category_scans WHERE account_id=$1),0)`, a.ID).Scan(&rev); err != nil {
		return err
	}
	if rev != st.Revision {
		return errCategoryChanged
	}
	if err = apply(tx); err != nil {
		return err
	}
	if terminal {
		if err = recordCategoryEvent(ctx, tx, a.WorkspaceID, a.ID, "", ""); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s postgresCategories) Invalidate(ctx context.Context, a accountWithProvider, st categoryState) error {
	if st.DriveID != "" {
		return s.publish(ctx, a, st, true, func(tx *sql.Tx) error {
			if _, err := tx.ExecContext(ctx, "UPDATE category_scans SET revision=revision+1 WHERE account_id=$1", a.ID); err != nil {
				return err
			}
			// Keep a tombstone while drives.list still reports membership.
			// Re-discovering a denied drive must not restart the user scan.
			if _, err := tx.ExecContext(ctx, `UPDATE category_drive_scans SET requested=false,checkpoint=NULL,page_token='',failure='denied',indexed=false,updated_at=now(),next_at=now()+interval '5 minutes' WHERE account_id=$1 AND drive_id=$2`, a.ID, st.DriveID); err != nil {
				return err
			}
			_, err := tx.ExecContext(ctx, `DELETE FROM category_access WHERE account_id=$1 AND scan_drive=$2`, a.ID, st.DriveID)
			return err
		})
	}
	return s.Write(ctx, a, st, categoryBatch{Reset: true, Partial: true, Failure: "denied", After: time.Now().Add(time.Minute)})
}

func categoryObjectKey(id string) string {
	sum := sha256.Sum256([]byte(id))
	return hex.EncodeToString(sum[:])
}

type indexedFile struct {
	Kind   string
	Search string
	Entry  DriveEntry
	// Never null, so the column keeps its NOT NULL default.
	Ancestors []string
}

// Google rows are mappings to shared category_objects. Other providers use
// account-local paths as identity and keep full rows.
func categoryTable(a accountWithProvider) string {
	if a.Provider.Slug == "google_drive" {
		return "category_access"
	}
	return "category_local_files"
}

// Plan with the actual arguments. A cached generic plan cannot tell a huge
// pool or account from an empty one and may read every mapping.
const categoryPlan = pgx.QueryExecModeCacheDescribe

const incomingObjects = `WITH incoming AS MATERIALIZED (
 SELECT key,value->>'Kind' AS category,value->>'Search' AS search_name,common,category_private(value->'Entry') AS entry,
 ancestors,category_path_digest($2,ancestors,category_private(value->'Entry')) AS path,
 category_digest($2,key,value->>'Kind',value->>'Search',common) AS digest
 FROM jsonb_each($3::jsonb) CROSS JOIN LATERAL category_common(value->'Entry') common
 CROSS JOIN LATERAL (SELECT ARRAY(SELECT jsonb_array_elements_text(value->'Ancestors')) AS ancestors) chain)`

// The caller holds the account lock, so an object or path this account already
// maps cannot be collected. The conflict clause locks every other one until
// commit without changing it. Objects before paths, each in digest order,
// keeps concurrent accounts that publish the same files from deadlocking.
func upsertGoogleFiles(ctx context.Context, tx *sql.Tx, a accountWithProvider, generation uuid.UUID, drive string, payload []byte) error {
	if _, err := tx.ExecContext(ctx, incomingObjects+`
 INSERT INTO category_objects(workspace_id,object_key,category,search_name,entry,digest)
 SELECT $2,key,category,search_name,common,digest FROM incoming i
 WHERE NOT EXISTS(SELECT FROM category_objects o JOIN category_access x ON x.object_id=o.id AND x.account_id=$1 WHERE o.digest=i.digest)
 ORDER BY digest ON CONFLICT(digest) DO UPDATE SET entry=excluded.entry WHERE false`, categoryPlan, a.ID, a.WorkspaceID, payload); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, incomingObjects+`
 INSERT INTO category_paths(workspace_id,ancestors,entry,digest)
 SELECT DISTINCT ON (path) $2,ancestors,entry,path FROM incoming i
 WHERE NOT EXISTS(SELECT FROM category_paths p JOIN category_access x ON x.path_id=p.id AND x.account_id=$1 WHERE p.digest=i.path)
 ORDER BY path ON CONFLICT(digest) DO UPDATE SET ancestors=excluded.ancestors WHERE false`, categoryPlan, a.ID, a.WorkspaceID, payload); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, incomingObjects+`
 MERGE INTO category_access x USING (
 SELECT i.*,COALESCE(i.entry->>'source','my_drive') AS source,o.id AS object_id,p.id AS path_id,mine.object_id AS old_id FROM incoming i LEFT JOIN category_objects o ON o.digest=i.digest
 LEFT JOIN category_paths p ON p.digest=i.path
 LEFT JOIN (SELECT o.object_key,x.object_id FROM category_objects o JOIN category_access x ON x.object_id=o.id AND x.account_id=$1
 WHERE o.workspace_id=$2 AND o.object_key=ANY(ARRAY(SELECT key FROM incoming))) mine ON mine.object_key=i.key
 ) n ON x.account_id=$1 AND x.object_id=n.old_id
 WHEN MATCHED AND (x.object_id,x.generation,x.scan_drive,x.path_id) IS DISTINCT FROM (n.object_id,$4::uuid,$5::text,n.path_id)
 THEN UPDATE SET object_id=n.object_id,generation=$4,scan_drive=$5,path_id=n.path_id,source=n.source
 WHEN NOT MATCHED THEN INSERT(object_id,account_id,generation,scan_drive,path_id,source)
 VALUES(n.object_id,$1,$4,$5,n.path_id,n.source)`, categoryPlan, a.ID, a.WorkspaceID, payload, generation, drive)
	return err
}

// Migrations 17 and 25 maintain file_count on bulk INSERT and DELETE in this
// transaction. Upserts never move an existing file between accounts.
func (s postgresCategories) Write(ctx context.Context, a accountWithProvider, st categoryState, b categoryBatch) error {
	if st.Discovery {
		return s.publish(ctx, a, st, b.terminal(), func(tx *sql.Tx) error { return discoverDrives(ctx, tx, a.ID, st, b) })
	}
	if b.Delta && b.Generation == uuid.Nil {
		b.Generation = st.Generation
	}
	if b.Reset {
		b = categoryBatch{Reset: true, Failure: b.Failure, Partial: b.Partial, After: b.After, DrivesChanged: b.DrivesChanged, RemovedDrives: b.RemovedDrives}
	}
	failureOnly := b.Partial && !b.Complete && len(b.Files) == 0 && len(b.Removed) == 0
	if b.Generation == uuid.Nil && failureOnly {
		b.Generation = st.Generation
	}
	if (b.Generation == uuid.Nil && !b.Reset && !failureOnly) || (b.Complete && b.Partial && !b.Delta) {
		return errors.New("invalid category generation or completion")
	}
	// A complete one-page listing already contains the entire live set.
	// Reuse the generation so unchanged rows need no WAL-producing update.
	single := b.Pages == 1 && b.Complete && !b.Delta
	if single && st.Generation != uuid.Nil {
		b.Generation = st.Generation
	}
	files := make(map[string]indexedFile, len(b.Files))
	removed := make([]string, 0, len(b.Removed))
	for _, id := range b.Removed {
		removed = append(removed, categoryObjectKey(id))
	}
	for _, f := range b.Files {
		id := f.Prefix + f.Name
		if a.Provider.Slug == "google_drive" {
			id = f.ID
			if id == "" {
				return errors.New("missing Google file id")
			}
		}
		key := categoryObjectKey(id)
		managed := connectors.IsVirtualBlob(f.Prefix + f.Name)
		if managed || f.Type != "file" || f.Shortcut || f.Name == "" || !categoryEntrySource(&f, a, st) {
			if b.Delta || managed {
				removed = append(removed, key)
			}
			continue
		}
		f.AccountID, f.AccountName, f.ProviderSlug = "", "", ""
		files[key] = indexedFile{fileCategory(f.Name, f.ContentType), strings.ToLower(f.Name), f, append([]string{}, f.ancestors...)}
	}
	google, table := a.Provider.Slug == "google_drive", categoryTable(a)
	payload, err := json.Marshal(files)
	if err != nil {
		return err
	}
	return s.publish(ctx, a, st, b.terminal(), func(tx *sql.Tx) error {
		if err := saveCategoryScan(ctx, tx, a.ID, st, b); err != nil {
			return err
		}
		if b.Reset {
			if b.Failure == "denied" {
				if _, err := tx.ExecContext(ctx, "DELETE FROM category_drive_scans WHERE account_id=$1", a.ID); err != nil {
					return err
				}
				_, err := tx.ExecContext(ctx, "DELETE FROM "+table+" WHERE account_id=$1", a.ID)
				return err
			}
			_, err := tx.ExecContext(ctx, "DELETE FROM "+table+" WHERE account_id=$1 AND scan_drive=$2", a.ID, st.DriveID)
			return err
		}
		var err error
		if b.DropPrefix != "" {
			if !strings.HasSuffix(b.DropPrefix, "/") || !validDrivePath(strings.TrimSuffix(b.DropPrefix, "/")) {
				return errors.New("invalid category prefix")
			}
			if _, err = tx.ExecContext(ctx, `DELETE FROM category_local_files WHERE account_id=$1 AND starts_with(entry->>'prefix',$2)`, a.ID, b.DropPrefix); err != nil {
				return err
			}
		}
		if len(removed) > 0 {
			query, args := `DELETE FROM category_local_files WHERE account_id=$1 AND object_key=ANY($2::text[]) AND scan_drive=$3`, []any{a.ID, removed, st.DriveID}
			if google {
				query = `DELETE FROM category_access WHERE account_id=$1 AND scan_drive=$3
 AND object_id IN (SELECT id FROM category_objects WHERE workspace_id=$4 AND object_key=ANY($2::text[]))`
				args = append(args, a.WorkspaceID)
			}
			if _, err := tx.ExecContext(ctx, query, args...); err != nil {
				return err
			}
		}
		if len(files) > 0 && google {
			if err = upsertGoogleFiles(ctx, tx, a, b.Generation, st.DriveID, payload); err != nil {
				return err
			}
		} else if len(files) > 0 {
			_, err = tx.ExecContext(ctx, `INSERT INTO category_local_files(account_id,object_key,generation,category,search_name,entry,scan_drive,ancestors)
 SELECT $1,key,$2,value->>'Kind',value->>'Search',value->'Entry',$4,ARRAY(SELECT jsonb_array_elements_text(value->'Ancestors')) FROM jsonb_each($3::jsonb)
 ON CONFLICT(account_id,object_key) DO UPDATE SET generation=excluded.generation,category=excluded.category,
 search_name=excluded.search_name,entry=excluded.entry,scan_drive=excluded.scan_drive,ancestors=excluded.ancestors
 WHERE (category_local_files.generation,category_local_files.category,category_local_files.entry,category_local_files.ancestors) IS DISTINCT FROM (excluded.generation,excluded.category,excluded.entry,excluded.ancestors)`, a.ID, b.Generation, payload, st.DriveID)
			if err != nil {
				return err
			}
		}
		if single && google {
			_, err = tx.ExecContext(ctx, `DELETE FROM category_access x USING category_objects o
 WHERE x.account_id=$1 AND x.scan_drive=$3 AND o.id=x.object_id AND NOT ($2::jsonb ? o.object_key)`, a.ID, payload, st.DriveID)
		} else if single {
			_, err = tx.ExecContext(ctx, `DELETE FROM category_local_files WHERE account_id=$1 AND NOT ($2::jsonb ? object_key) AND scan_drive=$3`, a.ID, payload, st.DriveID)
		} else if b.Complete && !b.Delta {
			_, err = tx.ExecContext(ctx, "DELETE FROM "+table+` WHERE account_id=$1 AND generation<>$2 AND scan_drive=$3`, a.ID, b.Generation, st.DriveID)
		}
		return err
	})
}

// Intermediate pages have no history entry and keep a manual request active.
func (b categoryBatch) terminal() bool {
	return b.Complete || b.Failure != "" || b.Partial || b.Excluded
}
