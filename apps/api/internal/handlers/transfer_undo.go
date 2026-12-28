package handlers

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"slices"
	"time"

	"cloudrive/api/internal/lib/apperr"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// TransferUndo is the latest attempt to restore the originals of a move.
type TransferUndo struct {
	JobID      uuid.UUID  `json:"job_id"`
	Status     string     `json:"status"`
	Total      int64      `json:"total"`
	Done       int64      `json:"done"`
	Failed     int64      `json:"failed"`
	Reason     string     `json:"reason"`
	Message    string     `json:"message"`
	FinishedAt *time.Time `json:"finished_at"`
}

const transferUndoJoin = ` LEFT JOIN LATERAL (SELECT u.id,u.status,u.reason,u.finished_at,c.total,c.done,c.failed
 FROM storage_transfer_jobs u CROSS JOIN LATERAL (SELECT count(*) total,count(*) FILTER (WHERE status='done') done,
  count(*) FILTER (WHERE status='failed') failed FROM storage_transfer_items WHERE job_id=u.id) c
 WHERE u.undo_of=j.id ORDER BY u.id DESC LIMIT 1) u ON true `

var transferUndoMessages = map[string]string{
	"changed":     "The original was changed or replaced after the move, so it was left as it is.",
	"collision":   "Another item now uses the original name. Nothing was overwritten.",
	"missing":     "The original is no longer available, or its folder is in Trash.",
	"parent":      "Its original folder could not be restored.",
	"unconfirmed": "It could not be proven that this transfer removed the original, so nothing was changed.",
	"canceled":    "Canceled before this item was restored.",
	"quota":       "The provider limit was reached. Restoring continues later.",
}

func transferUndoMessage(code string) string {
	if m, ok := transferUndoMessages[code]; ok {
		return m
	}
	return transferMessages[code]
}

func (j *TransferJob) undoable() bool {
	return j.move() && j.FinishedAt != nil && j.UndoAvailable > 0 && j.sourceCurrent && (j.Undo == nil || j.Undo.FinishedAt != nil)
}

// undoTransfer queues a restore of everything this move put in Trash. The
// copies at the destination are not part of it.
func undoTransfer(c fiber.Ctx, t transferCall) error {
	var in struct {
		Key     uuid.UUID `json:"idempotency_key"`
		Confirm bool      `json:"confirm_restore"`
	}
	if err := transferBody(c, 1024, &in); err != nil {
		return err
	}
	if in.Key == uuid.Nil || !in.Confirm {
		return apperr.New(apperr.KindBadRequest, "Confirm that the originals are restored and the copies are kept.")
	}
	return t.change(c, "", func(tx *sql.Tx, j *TransferJob) error {
		hash := sha256.Sum256([]byte("undo:" + j.ID.String()))
		var same bool
		err := tx.QueryRowContext(t.ctx, `SELECT request_hash=$4 FROM storage_transfer_jobs WHERE workspace_id=$1 AND user_id=$2 AND idempotency_key=$3`, t.ws, t.user, in.Key, hash[:]).Scan(&same)
		switch {
		case err == nil && same:
			return nil
		case err == nil:
			return apperr.New(apperr.KindConflict, "This request key was used for a different transfer.")
		case !errors.Is(err, sql.ErrNoRows):
			return err
		case !slices.Contains(j.Actions, "undo"):
			return apperr.New(apperr.KindConflict, "The originals of this transfer cannot be restored now.")
		}
		return startTransferUndo(t.ctx, tx, j.ID, t.user, in.Key, hash[:])
	})
}

// startTransferUndo runs while the original job is locked and finished.
func startTransferUndo(ctx context.Context, tx *sql.Tx, job, user, key uuid.UUID, hash []byte) error {
	var id uuid.UUID
	err := tx.QueryRowContext(ctx, `INSERT INTO storage_transfer_jobs(workspace_id,user_id,created_by,approved_by,idempotency_key,request_hash,origin,operation,status,plan,undo_of,
 file_conflict,folder_conflict,source_account_id,source_epoch,source_name,source_provider,dest_account_id,dest_virtual_pool_id,dest_shared_pool_id,dest_epoch,dest_name,dest_provider,selection)
 SELECT workspace_id,$2,$2,$2,$3,$4,origin,'restore','queued',1,id,
 'skip','skip',source_account_id,source_epoch,source_name,source_provider,dest_account_id,dest_virtual_pool_id,dest_shared_pool_id,dest_epoch,dest_name,dest_provider,'[]'
 FROM storage_transfer_jobs WHERE id=$1 RETURNING id`, job, user, key, hash).Scan(&id)
	if err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO storage_transfer_items(job_id,undo_of,item_key,depth,path,source_id,source_key,name,folder,size,version,checksum,modified_at,proof)
 SELECT $2,id,item_key,depth,path,source_id,source_key,name,folder,size,version,checksum,modified_at,proof
 FROM storage_transfer_items WHERE job_id=$1 AND proof<>'' ORDER BY id`, job, id); err != nil {
		return err
	}
	// A Google file needs its folder back first. A key does not: there a
	// folder that cannot be restored must not hold back its files.
	_, err = tx.ExecContext(ctx, `UPDATE storage_transfer_items c SET parent_id=p.id FROM storage_transfer_items o,storage_transfer_items p
 WHERE c.job_id=$1 AND o.id=c.undo_of AND p.job_id=$1 AND p.undo_of=o.parent_id AND c.source_id<>''`, id)
	return err
}

// restore puts one original back and records it on both jobs.
func (r *transferRun) restore(ctx context.Context, i *transferItem) error {
	f, err := r.file(i)
	if err == nil {
		err = r.authorize(ctx, r.job)
	}
	if err == nil {
		err = r.engine.RestoreSource(ctx, f)
	}
	if err != nil {
		return r.fail(ctx, i, err)
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	var saved int
	err = r.db.QueryRowContext(ctx, `WITH i AS (UPDATE storage_transfer_items SET status='done',reason='',proof='',bytes_done=GREATEST(size,0)
  WHERE id=$1 AND job_id=$2 AND EXISTS(SELECT FROM storage_transfer_jobs WHERE id=$2 AND lease=$3 FOR SHARE) RETURNING undo_of),
 o AS (UPDATE storage_transfer_items o SET restored_at=now(),proof='' FROM i WHERE o.id=i.undo_of)
 SELECT count(*) FROM i`, i.ID, r.job.ID, r.job.lease).Scan(&saved)
	if err == nil && saved != 1 {
		err = errTransferStopped
	}
	return err
}
