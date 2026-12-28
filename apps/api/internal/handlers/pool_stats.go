package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type poolOwnerDistribution struct {
	AccountID    *uuid.UUID `json:"account_id"`
	Name         string     `json:"name"`
	Files        int64      `json:"files"`
	Bytes        int64      `json:"bytes"`
	UnknownSizes int64      `json:"unknown_sizes"`
}

type poolDistribution struct {
	Files        int64                   `json:"files"`
	Bytes        int64                   `json:"bytes"`
	UnknownSizes int64                   `json:"unknown_sizes"`
	Partial      bool                    `json:"partial"`
	Scope        string                  `json:"scope"`
	FolderID     string                  `json:"folder_id"`
	IndexedAt    *time.Time              `json:"indexed_at"`
	Stale        bool                    `json:"stale"`
	Accounts     []poolOwnerDistribution `json:"accounts"`
}

type poolStatsHandler struct {
	pools *poolHandler
}

// NewPoolStats constructs the handler for virtual pool distribution statistics.
func NewPoolStats(app *app.Application) *poolStatsHandler {
	return &poolStatsHandler{pools: &poolHandler{app: app}}
}

type poolStatsFolderState struct {
	exists       bool
	scannedAt    time.Time
	partial      bool
	fresh        bool
	membersStale bool
}

func loadPoolStatsState(ctx context.Context, tx *sql.Tx, ws, pool uuid.UUID, folder string) (poolStatsFolderState, error) {
	var st poolStatsFolderState
	var scannedAt sql.NullTime
	var partial, fresh sql.NullBool
	err := tx.QueryRowContext(ctx, `SELECT
 f.scanned_at,
 f.partial,
 f.scanned_at > clock_timestamp() - interval '60 seconds',
 EXISTS (
  SELECT 1
  FROM storage_pool_members m
  JOIN storage_accounts a ON a.id = m.account_id
  JOIN providers p ON p.id = a.provider_id
  WHERE m.pool_id = $1
    AND a.workspace_id = $2
    AND `+activeCategoryAccount+poolRoot+`
    AND m.checked_at <= clock_timestamp() - interval '60 seconds'
 )
 FROM storage_pools sp
 LEFT JOIN storage_pool_folders f ON f.pool_id = sp.id AND f.folder_id = $3
 WHERE sp.id = $1 AND sp.workspace_id = $2`, pool, ws, folder).Scan(&scannedAt, &partial, &fresh, &st.membersStale)
	if errors.Is(err, sql.ErrNoRows) {
		return st, apperr.ErrNotFound
	}
	if err != nil {
		return st, err
	}
	if scannedAt.Valid {
		st.exists = true
		st.scannedAt = scannedAt.Time
		st.partial = partial.Bool
		st.fresh = fresh.Bool
	}
	return st, nil
}

func distributionScope(isRoot, hasFolder, fresh, partial bool) string {
	target := "current folder"
	if isRoot {
		target = "pool root"
	}
	if !hasFolder {
		return "No indexed files for " + target + " yet — open Files to scan (subfolders excluded)"
	}
	base := "Direct files in " + target + " (subfolders excluded)"
	if !fresh {
		base = "Direct files in " + target + " from last index — open Files to refresh (subfolders excluded)"
	}
	if partial {
		base += "; partial — some accounts or entries unavailable"
	}
	return base
}

func queryPoolDistribution(ctx context.Context, tx *sql.Tx, ws, pool uuid.UUID, folder, rootFolder string) (poolDistribution, error) {
	st, err := loadPoolStatsState(ctx, tx, ws, pool, folder)
	if err != nil {
		return poolDistribution{}, err
	}
	out := poolDistribution{
		FolderID: folder,
		Stale:    !st.exists || !st.fresh,
		Accounts: []poolOwnerDistribution{},
	}
	if st.exists {
		t := st.scannedAt
		out.IndexedAt = &t
	}
	isRoot := folder == rootFolder

	var usableCount, totalMembers int
	var raw json.RawMessage
	if st.exists {
		err = tx.QueryRowContext(ctx, `WITH usable AS (
 SELECT m.account_id, m.permission_id, a.display_name, a.account_email
 FROM storage_pool_members m
 JOIN storage_accounts a ON a.id = m.account_id
 JOIN providers p ON p.id = a.provider_id
 WHERE m.pool_id = $1
   AND m.status IN ('ok', 'read_only')
   AND m.checked_at > clock_timestamp() - interval '60 seconds'
   AND a.workspace_id = $2
   AND `+activeCategoryAccount+poolRoot+`
), visible AS (
 SELECT f.file_id, f.size_bytes, f.owner_permission_id, f.owner_name, f.owner_email
 FROM storage_pool_files f
 WHERE f.pool_id = $1
   AND f.parent_id = $3
   AND NOT f.is_folder
   AND EXISTS (
    SELECT 1
    FROM storage_pool_access x
    JOIN usable u ON u.account_id = x.account_id
    WHERE x.pool_id = f.pool_id AND x.file_id = f.file_id
   )
), grouped AS (
 SELECT
  v.owner_permission_id,
  o.account_id,
  CASE
   WHEN o.account_id IS NOT NULL THEN
    COALESCE(NULLIF(o.display_name, ''), NULLIF(MAX(v.owner_name), ''), NULLIF(o.account_email, ''), 'Connected account')
   ELSE
    COALESCE(NULLIF(MAX(v.owner_name), ''), NULLIF(MAX(v.owner_email), ''), 'Unknown owner')
  END AS name,
  COUNT(*)::bigint AS files,
  COALESCE(SUM(CASE WHEN v.size_bytes IS NOT NULL AND v.size_bytes >= 0 THEN v.size_bytes ELSE 0 END), 0)::bigint AS bytes,
  COUNT(*) FILTER (WHERE v.size_bytes IS NULL OR v.size_bytes < 0)::bigint AS unknown_sizes
 FROM visible v
 LEFT JOIN usable o ON v.owner_permission_id <> '' AND o.permission_id = v.owner_permission_id
 GROUP BY v.owner_permission_id, o.account_id, o.display_name, o.account_email
)
SELECT
 (SELECT COUNT(*) FROM usable),
 (SELECT COUNT(*) FROM storage_pool_members WHERE pool_id = $1),
 COALESCE((SELECT SUM(files) FROM grouped), 0)::bigint,
 COALESCE((SELECT SUM(bytes) FROM grouped), 0)::bigint,
 COALESCE((SELECT SUM(unknown_sizes) FROM grouped), 0)::bigint,
 COALESCE((
  SELECT jsonb_agg(
   jsonb_build_object(
    'account_id', g.account_id,
    'name', g.name,
    'files', g.files,
    'bytes', g.bytes,
    'unknown_sizes', g.unknown_sizes
   )
   ORDER BY g.bytes DESC, g.files DESC, lower(g.name), g.name, g.account_id NULLS LAST
  )
  FROM grouped g
 ), '[]'::jsonb)`, pool, ws, folder).Scan(&usableCount, &totalMembers, &out.Files, &out.Bytes, &out.UnknownSizes, &raw)
		if err != nil {
			return poolDistribution{}, err
		}
		if err := json.Unmarshal(raw, &out.Accounts); err != nil {
			return poolDistribution{}, err
		}
		out.Partial = st.partial || out.Stale || usableCount < totalMembers
	} else {
		out.Partial = true
	}
	out.Scope = distributionScope(isRoot, st.exists, st.fresh, out.Partial)
	return out, nil
}

// Distribution returns distinct direct-child file counts and sizes grouped by
// actual owner for the requested pool folder, reusing the verified dedup index
// populated by Files without crawling folder contents.
func (h *poolStatsHandler) Distribution(c fiber.Ctx) error {
	ws, user, id, err := h.pools.poolScope(c)
	if err != nil {
		return err
	}
	requested := ""
	if raw := c.Query("folder_id"); raw != "" {
		if requested, err = parsePoolFolder(raw); err != nil {
			return err
		}
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolTimeout)
	defer cancel()

	var pool poolView
	var st poolStatsFolderState
	var out poolDistribution
	folder := requested
	served := false
	err = h.pools.tx(ctx, ws, user, func(tx *sql.Tx) error {
		var err error
		pool, err = loadPool(ctx, tx, ws, id)
		if err != nil {
			return err
		}
		if folder == "" {
			folder = pool.FolderID
		}
		st, err = loadPoolStatsState(ctx, tx, ws, id, folder)
		if err != nil {
			return err
		}
		needPath := folder != pool.FolderID && (!st.exists || !st.fresh)
		if !st.membersStale && !needPath {
			out, err = queryPoolDistribution(ctx, tx, ws, id, folder, pool.FolderID)
			served = err == nil
		}
		return err
	})
	if err != nil {
		return err
	}
	if served {
		return dtos.OK(c, out)
	}

	needPath := folder != pool.FolderID && (!st.exists || !st.fresh)
	var checks []poolCheck
	pool, checks, err = h.pools.verify(ctx, ws, user, id)
	if err != nil {
		return err
	}
	if needPath {
		if _, err := h.pools.path(ctx, pool, checks, folder); err != nil {
			return err
		}
	}

	err = h.pools.tx(ctx, ws, user, func(tx *sql.Tx) error {
		current, err := loadPool(ctx, tx, ws, id)
		if err != nil {
			return err
		}
		out, err = queryPoolDistribution(ctx, tx, ws, id, folder, current.FolderID)
		return err
	})
	if err != nil {
		return err
	}
	return dtos.OK(c, out)
}
