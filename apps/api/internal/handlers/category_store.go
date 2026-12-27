package handlers

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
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
	indexed bool
}

type categoryStore interface {
	Accounts(context.Context) ([]categoryAccount, error)
	Read(context.Context, accountWithProvider) (categoryState, error)
	Write(context.Context, accountWithProvider, categoryState, categoryBatch) error
	Invalidate(context.Context, accountWithProvider, categoryState) error
}
type categoryState struct {
	Failure    string
	Scope      string
	Revision   int64
	Generation uuid.UUID
	Checkpoint []byte
	Indexed    bool
	Partial    bool
	UpdatedAt  time.Time
}
type categoryBatch struct {
	// A terminal exclusion is safe to sweep. Partial instead blocks a full sweep.
	Excluded   bool
	DropPrefix string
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

const activeCategoryAccount = `a.status='active' AND a.deleted_at IS NULL AND p.is_active AND p.deleted_at IS NULL`

const categorySources = `
FROM storage_accounts a JOIN providers p ON p.id=a.provider_id
JOIN workspaces w ON w.id=a.workspace_id
WHERE ` + activeCategoryAccount + ` AND w.deleted_at IS NULL`

func (s postgresCategories) Accounts(ctx context.Context) ([]categoryAccount, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT a.id,a.workspace_id,a.provider_id,a.external_account_id,a.display_name,a.account_email,
 COALESCE(a.settings,'{}'),p.slug,p.protocol,a.category_epoch,EXISTS(SELECT FROM category_scans s WHERE s.account_id=a.id AND s.indexed) `+categorySources+" ORDER BY a.id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var accounts []categoryAccount
	for rows.Next() {
		var a categoryAccount
		var settings []byte
		if err := rows.Scan(&a.ID, &a.WorkspaceID, &a.ProviderID, &a.ExternalAccountID, &a.DisplayName, &a.AccountEmail, &settings, &a.Provider.Slug, &a.Provider.Protocol, &a.epoch, &a.indexed); err != nil {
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
 COALESCE(indexed,false),COALESCE(partial,false),COALESCE(failure,''),updated_at
 FROM (SELECT a.id,a.category_epoch `+currentCategorySource+`) src
 LEFT JOIN category_scans ON account_id=src.id`, categoryArgs(a)...).Scan(&st.Scope, &st.Revision, &st.Generation, &st.Checkpoint, &st.Indexed, &st.Partial, &st.Failure, &updated)
	st.UpdatedAt = updated.Time
	return st, err
}

var errCategoryChanged = errors.New("category source or checkpoint changed")

// Serialize publishers per account. Check revision in a second statement
// after acquiring the lock so a waiting writer sees the winner's commit.
func (s postgresCategories) publish(ctx context.Context, a accountWithProvider, st categoryState, apply func(*sql.Tx) error) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var epoch string
	if err = tx.QueryRowContext(ctx, "SELECT a.category_epoch "+currentCategorySource+" FOR UPDATE OF a", categoryArgs(a)...).Scan(&epoch); err != nil {
		return err
	}
	if epoch != st.Scope {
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
	return tx.Commit()
}

func (s postgresCategories) Invalidate(ctx context.Context, a accountWithProvider, st categoryState) error {
	return s.Write(ctx, a, st, categoryBatch{Reset: true, Partial: true, Failure: "denied"})
}

func categoryObjectKey(id string) string {
	sum := sha256.Sum256([]byte(id))
	return hex.EncodeToString(sum[:])
}

type indexedFile struct {
	Kind   string
	Search string
	Entry  DriveEntry
}

// Migration 17 maintains file_count on bulk INSERT and DELETE in this
// transaction. Upserts never move an existing file between accounts.
func (s postgresCategories) Write(ctx context.Context, a accountWithProvider, st categoryState, b categoryBatch) error {
	if b.Delta && b.Generation == uuid.Nil {
		b.Generation = st.Generation
	}
	if b.Reset {
		b = categoryBatch{Reset: true, Failure: b.Failure, Partial: b.Partial}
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
		if f.Type != "file" || f.Shortcut || f.Unlinked || f.Name == "" {
			if b.Delta {
				removed = append(removed, key)
			}
			continue
		}
		f.AccountID, f.AccountName, f.ProviderSlug = "", "", ""
		files[key] = indexedFile{fileCategory(f.Name, f.ContentType), strings.ToLower(f.Name), f}
	}
	payload, err := json.Marshal(files)
	if err != nil {
		return err
	}
	return s.publish(ctx, a, st, func(tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, `INSERT INTO category_scans(account_id,revision,generation,checkpoint,indexed,partial,failure)
 VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(account_id) DO UPDATE SET revision=excluded.revision,
 generation=excluded.generation,checkpoint=excluded.checkpoint,indexed=excluded.indexed,
 partial=excluded.partial,failure=excluded.failure,updated_at=now()`, a.ID, st.Revision+1, b.Generation, b.Checkpoint, !b.Reset && (st.Indexed || b.Complete), b.Partial || b.Excluded, b.Failure)
		if err != nil {
			return err
		}
		if b.Reset {
			_, err = tx.ExecContext(ctx, `DELETE FROM category_files WHERE account_id=$1`, a.ID)
			return err
		}
		if b.DropPrefix != "" {
			if !strings.HasSuffix(b.DropPrefix, "/") || !validDrivePath(strings.TrimSuffix(b.DropPrefix, "/")) {
				return errors.New("invalid category prefix")
			}
			if _, err = tx.ExecContext(ctx, `DELETE FROM category_files WHERE account_id=$1 AND starts_with(entry->>'prefix',$2)`, a.ID, b.DropPrefix); err != nil {
				return err
			}
		}
		if len(removed) > 0 {
			if _, err := tx.ExecContext(ctx, `DELETE FROM category_files WHERE account_id=$1 AND object_key=ANY($2::text[])`, a.ID, removed); err != nil {
				return err
			}
		}
		if len(files) > 0 {
			_, err = tx.ExecContext(ctx, `INSERT INTO category_files(account_id,object_key,generation,category,search_name,entry)
 SELECT $1,key,$2,value->>'Kind',value->>'Search',value->'Entry' FROM jsonb_each($3::jsonb)
 ON CONFLICT(account_id,object_key) DO UPDATE SET generation=excluded.generation,category=excluded.category,
 search_name=excluded.search_name,entry=excluded.entry
 WHERE (category_files.generation,category_files.category,category_files.entry) IS DISTINCT FROM (excluded.generation,excluded.category,excluded.entry)`, a.ID, b.Generation, payload)
			if err != nil {
				return err
			}
		}
		if single {
			_, err = tx.ExecContext(ctx, `DELETE FROM category_files WHERE account_id=$1 AND NOT ($2::jsonb ? object_key)`, a.ID, payload)
		} else if b.Complete && !b.Delta {
			_, err = tx.ExecContext(ctx, `DELETE FROM category_files WHERE account_id=$1 AND generation<>$2`, a.ID, b.Generation)
		}
		return err
	})
}
