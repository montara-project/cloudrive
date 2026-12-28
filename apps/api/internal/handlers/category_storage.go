package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log/slog"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/apperr"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const (
	categoryStorageTimeout = 10 * time.Second
	categoryStorageRefresh = time.Minute   // shortest gap between manual measurements
	categoryStorageEvery   = 6 * time.Hour // age at which the sampler measures again
	categoryStorageBatch   = 20            // workspaces per sampler tick
)

var errCategoryStorageBusy = apperr.New(apperr.KindConflict, "Measurement already running")

// Migrations 25 and 37 split category_files into tables behind a view, which itself
// has no size. Names missing from the schema are skipped.
const categoryStorageSize = `(SELECT coalesce(sum(pg_total_relation_size(to_regclass(name))),0) FROM unnest(ARRAY[
 'category_files','category_objects','category_access','category_local_files','category_orphans','category_paths','category_path_orphans']) name)`

// Entries come from the counters kept by migration 17. Only Google IDs name
// the same file across accounts; other providers use a path, so equal paths in
// two accounts are different files. Bytes are this workspace's share, by
// entries, of the index tables with their indexes. The share never exposes the
// totals it is computed from.
const measureCategoryStorageSQL = `WITH own AS (
 SELECT s.account_id,s.file_count,p.slug='google_drive' AS google FROM category_scans s
 JOIN storage_accounts a ON a.id=s.account_id JOIN providers p ON p.id=a.provider_id WHERE a.workspace_id=$1
), counts AS (
 SELECT coalesce(sum(file_count),0) AS entries,
 coalesce(sum(file_count) FILTER (WHERE NOT google),0)+(SELECT count(*) FROM (
  SELECT FROM category_files f JOIN own o ON o.account_id=f.account_id AND o.google GROUP BY f.object_key) files) AS files
 FROM own
)
INSERT INTO category_storage_samples(workspace_id,day,measured_at,entries,unique_files,estimated_bytes)
SELECT $1,(now() AT TIME ZONE 'UTC')::date,now(),entries,files,
 coalesce(round(` + categoryStorageSize + `*entries/nullif((SELECT sum(file_count) FROM category_scans),0)),0)
FROM counts
ON CONFLICT(workspace_id,day) DO UPDATE SET measured_at=excluded.measured_at,entries=excluded.entries,
 unique_files=excluded.unique_files,estimated_bytes=excluded.estimated_bytes`

// measureCategoryStorage stores one sample unless a younger one than age
// exists. The lock allows one measurement per workspace across all servers.
func measureCategoryStorage(parent context.Context, db *sql.DB, ws uuid.UUID, age time.Duration) error {
	ctx, cancel := context.WithTimeout(parent, categoryStorageTimeout)
	defer cancel()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// Also stop the query on the server if this process loses the connection.
	if _, err = tx.ExecContext(ctx, "SET LOCAL statement_timeout='10s'"); err != nil {
		return err
	}
	var locked, fresh bool
	if err = tx.QueryRowContext(ctx, "SELECT pg_try_advisory_xact_lock(hashtextextended('category_storage:'||$1::text,0))", ws).Scan(&locked); err != nil {
		return err
	}
	if !locked {
		return errCategoryStorageBusy
	}
	// A separate statement, so it sees a sample committed just before the lock.
	if err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM category_storage_samples
 WHERE workspace_id=$1 AND measured_at>now()-make_interval(secs=>$2))`, ws, age.Seconds()).Scan(&fresh); err != nil || fresh {
		return err
	}
	if _, err = tx.ExecContext(ctx, measureCategoryStorageSQL, ws); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM category_storage_samples
 WHERE workspace_id=$1 AND day<=(now() AT TIME ZONE 'UTC')::date-30`, ws); err != nil {
		return err
	}
	return tx.Commit()
}

// sampleCategoryStorage measures due workspaces one at a time. Random order
// keeps workspaces that always time out from starving the others.
func sampleCategoryStorage(ctx context.Context, db *sql.DB, logger *slog.Logger) {
	rows, err := db.QueryContext(ctx, `SELECT w.id FROM workspaces w WHERE w.deleted_at IS NULL
 AND EXISTS(SELECT FROM storage_accounts a JOIN category_scans s ON s.account_id=a.id WHERE a.workspace_id=w.id)
 AND NOT EXISTS(SELECT FROM category_storage_samples c WHERE c.workspace_id=w.id AND c.measured_at>now()-make_interval(secs=>$1))
 ORDER BY random() LIMIT $2`, categoryStorageEvery.Seconds(), categoryStorageBatch)
	var due []uuid.UUID
	if err == nil {
		for rows.Next() {
			var id uuid.UUID
			if err = rows.Scan(&id); err != nil {
				break
			}
			due = append(due, id)
		}
		err = errors.Join(err, rows.Err(), rows.Close())
	}
	if err != nil {
		if ctx.Err() == nil {
			logger.Warn("category storage sampling failed", "error", err)
		}
		return
	}
	for _, ws := range due {
		err := measureCategoryStorage(ctx, db, ws, categoryStorageEvery)
		if ctx.Err() != nil {
			return
		}
		if err != nil && !errors.Is(err, errCategoryStorageBusy) {
			logger.Warn("category storage sample failed", "workspace", ws, "error", err)
		}
	}
}

func registerCategoryStorageSampler(r *fiber.App, a *app.Application) {
	ctx, cancel := context.WithCancel(context.Background())
	r.Hooks().OnListen(func(fiber.ListenData) error {
		go func() {
			ticker := time.NewTicker(10 * time.Minute)
			defer ticker.Stop()
			for {
				sampleCategoryStorage(ctx, a.DB, a.Logger)
				select {
				case <-ctx.Done():
					return
				case <-ticker.C:
				}
			}
		}()
		return nil
	})
	r.Hooks().OnPreShutdown(func() error { cancel(); return nil })
}

// RegisterCategoryStorage mounts the admin-only index storage report and its
// sampler, which runs only while the server listens.
func RegisterCategoryStorage(r *fiber.App, v1 fiber.Router, a *app.Application, auth fiber.Handler) {
	h := &s3GatewayHandler{app: a}
	v1.Get("/workspaces/:wsId/drive/categories/storage", auth, h.categoryStorage(false))
	v1.Post("/workspaces/:wsId/drive/categories/storage", auth, h.categoryStorage(true))
	registerCategoryStorageSampler(r, a)
}

func (h *s3GatewayHandler) categoryStorage(measure bool) fiber.Handler {
	return func(c fiber.Ctx) error {
		ws, err := h.driveWorkspace(c)
		if err != nil {
			return err
		}
		user, _ := currentUser(c)
		c.Set("Cache-Control", "private, no-store")
		samples, err := h.categoryStorageSamples(c.Context(), ws, user)
		if err == nil && measure {
			if err = measureCategoryStorage(c.Context(), h.app.DB, ws, categoryStorageRefresh); err == nil {
				samples, err = h.categoryStorageSamples(c.Context(), ws, user)
			}
		}
		if err != nil {
			return err
		}
		return c.JSON(fiber.Map{"data": samples})
	}
}

// Role and samples are read in one statement. Oldest day first.
func (h *s3GatewayHandler) categoryStorageSamples(parent context.Context, ws, user uuid.UUID) (json.RawMessage, error) {
	ctx, cancel := context.WithTimeout(parent, 5*time.Second)
	defer cancel()
	var samples json.RawMessage
	err := h.app.DB.QueryRowContext(ctx, `SELECT coalesce((SELECT jsonb_agg(jsonb_build_object('measured_at',measured_at,
 'entries',entries,'unique_files',unique_files,'estimated_bytes',estimated_bytes) ORDER BY day)
 FROM category_storage_samples WHERE workspace_id=$1),'[]'::jsonb)
 FROM workspaces w JOIN organization_members m ON m.organization_id=w.organization_id
 WHERE w.id=$1 AND w.deleted_at IS NULL AND m.user_id=$2 AND m.role IN ('owner','admin')`, ws, user).Scan(&samples)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, apperr.ErrForbidden
	}
	return samples, err
}
