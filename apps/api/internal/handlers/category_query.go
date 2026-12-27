package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type categoryProgress struct {
	AccountID    string `json:"account_id"`
	AccountName  string `json:"account_name"`
	ProviderSlug string `json:"provider_slug"`
	Queued       bool   `json:"queued"`
	Files        int    `json:"files"`
	More         bool   `json:"more"`
	UpdatedAt    string `json:"updated_at,omitempty"`
}

func categoryFilter(raw string) []string {
	if raw == "" {
		return nil
	}
	parts := strings.Split(raw, ",")
	for i := range parts {
		parts[i] = strings.TrimSpace(parts[i])
	}
	return parts
}

type categorySnapshot struct {
	accounts []accountWithProvider
	epochs   []uuid.UUID
	metadata dtos.Metadata
}

type categoryQueryer interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

// Each event takes a fresh snapshot of membership, filters and scan counters.
// No file rows or checkpoints are needed, even while the scan is in progress.
func (h *s3GatewayHandler) categoryStatus(ctx context.Context, owner categoryOwner, accounts, providers string) (dtos.Metadata, error) {
	snapshot, err := readCategorySnapshot(ctx, h.app.DB, owner, accounts, providers)
	return snapshot.metadata, err
}

func readCategorySnapshot(ctx context.Context, db categoryQueryer, owner categoryOwner, accounts, providers string) (categorySnapshot, error) {
	// The outer join yields one NULL account for an authorized empty scope,
	// and no rows at all for a revoked membership or deleted workspace.
	rows, err := db.QueryContext(ctx, `SELECT src.id,COALESCE(src.display_name,''),src.account_email,
 COALESCE(src.slug,''),src.category_epoch,COALESCE(s.indexed,false),COALESCE(s.partial,false),
 COALESCE(s.failure,''),s.account_id IS NULL,COALESCE(s.file_count,0),s.updated_at
 FROM workspaces scope
 JOIN organization_members m ON m.organization_id=scope.organization_id AND m.user_id=$2
 LEFT JOIN (SELECT a.id,a.workspace_id,a.display_name,a.account_email,p.slug,a.category_epoch
 FROM storage_accounts a JOIN providers p ON p.id=a.provider_id
 WHERE `+activeCategoryAccount+` AND a.workspace_id=$1 AND ($3::text[] IS NULL OR a.id::text=ANY($3))
 AND ($4::text[] IS NULL OR p.slug=ANY($4))) src ON src.workspace_id=scope.id
 LEFT JOIN category_scans s ON s.account_id=src.id
 WHERE scope.id=$1 AND scope.deleted_at IS NULL ORDER BY src.id`,
		owner.workspace, owner.user, categoryFilter(accounts), categoryFilter(providers))
	if err != nil {
		return categorySnapshot{}, err
	}
	defer rows.Close()
	var snapshot categorySnapshot
	authorized := false
	failed := []driveFailure{}
	indexed := 0
	pending := []categoryProgress{}
	partial := false
	for rows.Next() {
		authorized = true
		var id uuid.NullUUID
		var a accountWithProvider
		var epoch uuid.UUID
		var ready, incomplete bool
		var reason string
		var queued bool
		var files int
		var updated sql.NullTime
		if err := rows.Scan(&id, &a.DisplayName, &a.AccountEmail, &a.Provider.Slug, &epoch, &ready, &incomplete, &reason, &queued, &files, &updated); err != nil {
			return categorySnapshot{}, err
		}
		if !id.Valid {
			continue
		}
		a.ID = id.UUID
		if ready {
			indexed++
		} else if reason == "" {
			progress := categoryProgress{
				AccountID: a.ID.String(), AccountName: accountLabel(a.StorageAccount),
				ProviderSlug: a.Provider.Slug, Queued: queued, Files: files,
			}
			if updated.Valid {
				progress.UpdatedAt = updated.Time.UTC().Format(time.RFC3339Nano)
			}
			pending = append(pending, progress)
		}
		partial = partial || incomplete || reason != ""
		if reason != "" {
			failed = append(failed, driveFailure{a.ID.String(), accountLabel(a.StorageAccount), a.Provider.Slug, reason})
		}
		snapshot.accounts = append(snapshot.accounts, a)
		snapshot.epochs = append(snapshot.epochs, epoch)
	}
	if err := rows.Err(); err != nil {
		return categorySnapshot{}, err
	}
	if !authorized {
		return categorySnapshot{}, sql.ErrNoRows
	}
	snapshot.metadata = dtos.Metadata{"partial": partial, "retryable": false, "failed_accounts": failed,
		"indexing": len(pending) > 0, "indexing_accounts": pending, "indexed_accounts": indexed, "total_accounts": len(snapshot.accounts)}
	return snapshot, nil
}

// Read permissions, labels, progress and rows from one PostgreSQL snapshot.
// A new page rechecks access and epochs, but normal scan progress keeps
// the cursor usable. Object identity is independent of sort-sensitive names.
func (h *s3GatewayHandler) indexedCategories(c fiber.Ctx, owner categoryOwner, kind, q string) error {
	ctx, cancel := context.WithTimeout(c.Context(), 5*time.Second)
	defer cancel()
	tx, err := h.app.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		return err
	}
	defer tx.Rollback()
	snapshot, err := readCategorySnapshot(ctx, tx, owner, c.Query("accounts"), c.Query("providers"))
	if err == sql.ErrNoRows {
		return apperr.ErrForbidden
	}
	if err != nil {
		return err
	}
	ids := make([]string, 0, len(snapshot.accounts))
	byID := make(map[uuid.UUID]accountWithProvider, len(snapshot.accounts))
	for _, a := range snapshot.accounts {
		ids = append(ids, a.ID.String())
		byID[a.ID] = a
	}
	scope := categoryScope(c, owner.workspace, snapshot.accounts, 0, snapshot.epochs...)
	var pos categoryPosition
	if key := c.Query("cursor"); key != "" {
		var ok bool
		pos, ok = h.categories.load(key, scope)
		if !ok {
			return apperr.New(apperr.KindBadRequest, "Invalid or expired cursor")
		}
	}
	kinds := categoryGroups[kind]
	if len(kinds) == 0 {
		kinds = []string{kind}
	}
	rows, err := tx.QueryContext(ctx, `SELECT account_id,object_key,category,entry FROM category_files
 WHERE account_id=ANY($1::uuid[]) AND category=ANY($2::text[])
 AND (account_id,object_key)>($3,$4) AND ($5::text='' OR strpos(search_name,$5)>0)
 ORDER BY account_id,object_key LIMIT 101`, ids, kinds, pos.lastAccount, pos.lastKey, q)
	if err != nil {
		return err
	}
	defer rows.Close()
	data := []categoryEntry{}
	next := ""
	for rows.Next() {
		if len(data) == 100 {
			next = h.categories.save(owner, scope, pos)
			break
		}
		var raw []byte
		var category string
		if err := rows.Scan(&pos.lastAccount, &pos.lastKey, &category, &raw); err != nil {
			return err
		}
		var f DriveEntry
		if err := json.Unmarshal(raw, &f); err != nil {
			return err
		}
		a := byID[pos.lastAccount]
		f.AccountID, f.AccountName, f.ProviderSlug = a.ID.String(), accountLabel(a.StorageAccount), a.Provider.Slug
		data = append(data, categoryEntry{f, f.Prefix, category})
	}
	if err := rows.Close(); err != nil {
		return err
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}

	c.Set("Cache-Control", "private, no-store")
	snapshot.metadata["next_cursor"] = next
	return dtos.List(c, data, snapshot.metadata)
}
