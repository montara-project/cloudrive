package handlers

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const virtualMissing = 4 // "not found" answers before a file counts as gone

// discard gives up a blob that no file uses. A linked blob stays untouched.
// If this fails, the lease of the blob expires and the sweeper takes over.
func (e *virtualEngine) discard(ctx context.Context, id uuid.UUID, wait time.Duration) []uuid.UUID {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	ids, _ := virtualIDs(e.app.DB.QueryContext(ctx, `UPDATE virtual_blobs SET state='deleting',retry_at=clock_timestamp()+make_interval(secs=>$3)
 WHERE pool_id=$1 AND id=$2 AND state='writing' RETURNING id`, e.pool, id, wait.Seconds()))
	return ids
}

// drop forgets a blob that has no bytes at the provider.
func (e *virtualEngine) drop(ctx context.Context, id uuid.UUID) error {
	return e.tx(ctx, func(ctx context.Context, tx *sql.Tx) error {
		if err := virtualLinked(tx.ExecContext(ctx, "DELETE FROM virtual_blobs WHERE pool_id=$1 AND id=$2 AND state<>'stored'", e.pool, id)); err != nil {
			return err
		}
		return virtualForget(ctx, tx, id)
	})
}

// reap deletes blobs right away if that is quick. The sweeper does the rest.
func (e *virtualEngine) reap(ctx context.Context, ids []uuid.UUID) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	for _, id := range ids {
		if ctx.Err() != nil {
			return
		}
		if err := e.remove(ctx, id); err != nil {
			e.app.Logger.Warn("virtual pool cleanup postponed", "blob", id, "error", err)
		}
	}
}

// remove deletes one due blob at its provider. Claiming it first keeps
// replicas from repeating the call.
func (e *virtualEngine) remove(ctx context.Context, id uuid.UUID) error {
	var account uuid.UUID
	var owner string
	var attempts int
	err := e.app.DB.QueryRowContext(ctx, `UPDATE virtual_blobs SET attempts=attempts+1,retry_at=clock_timestamp()+least(power(2,least(attempts,20))*interval '2 minutes',interval '1 day')
 WHERE pool_id=$1 AND id=$2 AND state='deleting' AND retry_at<=clock_timestamp() RETURNING account_id,owner,attempts`, e.pool, id).Scan(&account, &owner, &attempts)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	t, err := e.at(ctx, id, account, owner)
	if err == nil {
		err = t.Conn.DeleteObject(ctx, virtualName(id))
	}
	if err == nil || attempts >= virtualMissing && errors.Is(err, connectors.ErrMissing) {
		return e.drop(ctx, id)
	}
	return virtualFailure(err)
}

// sweepVirtual finishes what requests and crashes left behind.
func sweepVirtual(ctx context.Context, a *app.Application) error {
	// Expire abandoned browser uploads through the same multipart cleanup below.
	_, err := a.DB.ExecContext(ctx, `WITH stale AS (
 SELECT id FROM virtual_upload_sessions WHERE updated_at<now()-interval '24 hours'
 AND (lease_until IS NULL OR lease_until<now()) ORDER BY updated_at LIMIT 100 FOR UPDATE SKIP LOCKED
 ), removed AS (DELETE FROM virtual_upload_sessions WHERE id IN (SELECT id FROM stale) RETURNING upload_id,state)
 UPDATE virtual_uploads SET expires_at=now() WHERE id IN (SELECT upload_id FROM removed WHERE state='uploading')`)
	if err != nil {
		return err
	}
	// A part that arrives meanwhile renews expires_at and is then not matched.
	_, err = a.DB.ExecContext(ctx, `WITH gone AS (SELECT id FROM virtual_uploads WHERE expires_at<now() ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED),
 freed AS (UPDATE virtual_blobs SET state='deleting',upload_id=NULL,retry_at=clock_timestamp() WHERE upload_id IN (SELECT id FROM gone))
 DELETE FROM virtual_uploads WHERE id IN (SELECT id FROM gone)`)
	if err != nil {
		return err
	}
	// The writer is gone, but its last request may still arrive.
	if _, err = a.DB.ExecContext(ctx, `UPDATE virtual_blobs SET state='deleting',retry_at=clock_timestamp()+make_interval(secs=>$1)
 WHERE state='writing' AND retry_at<clock_timestamp()`, virtualUnclear.Seconds()); err != nil {
		return err
	}
	rows, err := a.DB.QueryContext(ctx, `SELECT b.id,p.id,p.workspace_id FROM virtual_blobs b JOIN virtual_pools p ON p.id=b.pool_id
 WHERE b.state='deleting' AND b.retry_at<=clock_timestamp() ORDER BY b.retry_at LIMIT 500`)
	if err != nil {
		return err
	}
	defer rows.Close()
	type due struct{ blob, pool, ws uuid.UUID }
	var list []due
	for rows.Next() {
		var d due
		if err = rows.Scan(&d.blob, &d.pool, &d.ws); err != nil {
			return err
		}
		list = append(list, d)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	poolEach(len(list), func(i int) {
		ctx, cancel := context.WithTimeout(ctx, time.Minute)
		defer cancel()
		if err := newVirtualEngine(a, list[i].ws, list[i].pool).remove(ctx, list[i].blob); err != nil && ctx.Err() == nil {
			a.Logger.Warn("virtual pool cleanup postponed", "blob", list[i].blob, "error", err)
		}
	})
	return nil
}

// RegisterVirtualSweeper cleans up while the server listens.
func RegisterVirtualSweeper(r *fiber.App, a *app.Application) {
	ctx, cancel := context.WithCancel(context.Background())
	r.Hooks().OnListen(func(fiber.ListenData) error {
		go func() {
			ticker := time.NewTicker(time.Minute)
			defer ticker.Stop()
			for {
				if err := sweepVirtual(ctx, a); err != nil && ctx.Err() == nil {
					a.Logger.Warn("virtual pool cleanup failed", "error", err)
				}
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
