package handlers

import (
	"context"
	"database/sql"

	"cloudrive/api/internal/lib/apperr"
	"github.com/google/uuid"
)

// A failed health check (quota, timeout) says nothing about access, and
// browsing never rechecks Google. Only proven loss of access hides files.
const categoryPoolMember = `pm.status NOT IN ('denied','missing','identity_changed','owner_changed')`

type categoryPool struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
}

func parseCategoryPool(raw string) (uuid.NullUUID, error) {
	if raw == "" {
		return uuid.NullUUID{}, nil
	}
	id, err := uuid.Parse(raw)
	if err != nil {
		return uuid.NullUUID{}, apperr.New(apperr.KindBadRequest, "Invalid pool id")
	}
	return uuid.NullUUID{UUID: id, Valid: true}, nil
}

// tagCategoryPools names the pools of each Google file on a page. It applies
// the page's own account and source filters, so filtering by a listed pool
// always returns the file again. Callers must be owners or admins.
func tagCategoryPools(ctx context.Context, tx *sql.Tx, ws uuid.UUID, accounts []string, filter categorySelection, data []categoryEntry) error {
	entries := map[string]*categoryEntry{}
	keys := []string{}
	for i := range data {
		if data[i].ProviderSlug == "google_drive" {
			key := categoryObjectKey(data[i].ID)
			entries[key] = &data[i]
			keys = append(keys, key)
		}
	}
	if len(keys) == 0 {
		return nil
	}
	// Read only the page's mappings before joining pools, which match most files.
	rows, err := tx.QueryContext(ctx, `WITH page AS MATERIALIZED (
 SELECT o.object_key,x.account_id,h.ancestors FROM category_objects o JOIN category_access x ON x.object_id=o.id
 JOIN category_paths h ON h.id=x.path_id
 WHERE o.workspace_id=$3 AND o.object_key=ANY($1::text[]) AND x.account_id=ANY($2::uuid[])
 AND ($4::text='' OR x.source=$4) AND ($5::text='' OR x.scan_drive=$5)
 )
 SELECT f.object_key,sp.id,sp.name
 FROM page f JOIN storage_pool_members pm ON pm.account_id=f.account_id
 JOIN storage_pools sp ON sp.id=pm.pool_id AND sp.folder_id=ANY(f.ancestors)
 JOIN storage_accounts a ON a.id=f.account_id JOIN providers p ON p.id=a.provider_id
 WHERE sp.workspace_id=$3 AND `+categoryPoolMember+poolRoot+`
 GROUP BY f.object_key,sp.id ORDER BY lower(sp.name),sp.id`, categoryPlan, keys, accounts, ws, filter.source, filter.drive)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var key string
		var pool categoryPool
		if err := rows.Scan(&key, &pool.ID, &pool.Name); err != nil {
			return err
		}
		entries[key].Pools = append(entries[key].Pools, pool)
	}
	return rows.Err()
}

// collectAncestry relists an account indexed before folder IDs were stored.
// Bumping the revision fences a page already in flight. No file is removed.
func collectAncestry(ctx context.Context, tx *sql.Tx, account uuid.UUID) error {
	res, err := tx.ExecContext(ctx, `UPDATE category_scans SET ancestry=true,revision=revision+1
 WHERE account_id=$1 AND NOT ancestry AND failure<>'denied'`, account)
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil || n == 0 {
		return err
	}
	return restartUser(ctx, tx, account)
}
