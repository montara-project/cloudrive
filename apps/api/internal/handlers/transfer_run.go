package handlers

import (
	"context"
	"database/sql"
	"errors"
	"sync"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

// transfer runs an approved job: folders from the top, then files, then for
// a move the emptied source folders from the bottom. A restore puts folders
// and then files back in the same order.
func (r *transferRun) transfer(ctx context.Context) error {
	folder, file := r.folder, r.item
	if r.job.Operation == "restore" {
		folder, file = r.restore, r.restore
	}
	for {
		i, err := r.next(ctx, `i.folder AND i.status='pending' AND (p.id IS NULL OR p.status IN ('verified','done')) ORDER BY i.depth,i.id`)
		if err != nil {
			return err
		}
		if i == nil {
			break
		}
		if err = folder(ctx, i); err != nil {
			return err
		}
	}
	// Folders that wait for a retry hold back everything below them.
	var waiting bool
	if err := r.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM storage_transfer_items WHERE job_id=$1 AND folder AND status='pending')`, r.job.ID).Scan(&waiting); err != nil {
		return err
	}
	if waiting {
		return errTransferLater
	}
	if err := r.files(ctx, file); err != nil {
		return err
	}
	for r.job.move() {
		i, err := r.next(ctx, `i.folder AND i.status='verified' AND NOT EXISTS(SELECT FROM storage_transfer_items c WHERE c.parent_id=i.id AND c.status IN ('pending','running','verified')) ORDER BY i.depth DESC,i.id`)
		if err != nil {
			return err
		}
		if i == nil {
			break
		}
		if err = r.emptied(ctx, i); err != nil {
			return err
		}
	}
	if err := r.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM storage_transfer_items WHERE job_id=$1 AND status IN ('pending','running','verified'))`, r.job.ID).Scan(&waiting); err != nil {
		return err
	}
	if waiting {
		return errTransferLater
	}
	return nil
}

// next marks one due item as running.
func (r *transferRun) next(ctx context.Context, where string) (*transferItem, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if err = holdTransfer(ctx, tx, r.job); err != nil {
		return nil, err
	}
	i, err := scanTransferItem(tx.QueryRowContext(ctx, transferItemSelect+`WHERE i.job_id=$1 AND i.next_at<=now() AND `+where+` LIMIT 1`, r.job.ID))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE storage_transfer_items SET status='running' WHERE id=$1`, i.ID); err != nil {
		return nil, err
	}
	return i, tx.Commit()
}

func (r *transferRun) files(ctx context.Context, run func(context.Context, *transferItem) error) error {
	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	var workers sync.WaitGroup
	for range transferFiles {
		workers.Go(func() {
			defer func() {
				if recover() != nil {
					cancel(errTransferPanic)
				}
			}()
			for {
				i, err := r.next(ctx, `NOT i.folder AND i.status IN ('pending','verified') ORDER BY i.id`)
				if err == nil && i != nil {
					err = run(ctx, i)
				}
				if err != nil {
					cancel(err)
				}
				if err != nil || i == nil {
					return
				}
			}
		})
	}
	workers.Wait()
	return context.Cause(ctx)
}

// fail records an item failure. It returns an error only when the whole job
// has to stop.
func (r *transferRun) fail(ctx context.Context, i *transferItem, err error) error {
	if ctx.Err() != nil {
		return context.Cause(ctx)
	}
	if errors.Is(err, errTransferStopped) || errors.Is(err, errTransferRole) || errors.Is(err, errTransferAccount) || errors.Is(err, context.Canceled) {
		return err
	}
	code, final := transferReason(err)
	if code == "quota" {
		return err // the next file would hit the same limit, so the job waits
	}
	status := "pending"
	if i.created {
		status = "verified"
	}
	if final || i.attempts+1 >= transferAttempts {
		if i.proof != "" && r.job.move() && !final {
			code = "unconfirmed" // the trash request may have been carried out
		}
		if err = r.update(ctx, r.job, i.ID, `status='failed',reason=$4,attempts=attempts+1`, code); err != nil || !i.Folder || i.created {
			return err
		}
		_, err = r.db.ExecContext(ctx, `WITH RECURSIVE t AS (SELECT id FROM storage_transfer_items WHERE parent_id=$1
 UNION ALL SELECT c.id FROM storage_transfer_items c JOIN t ON c.parent_id=t.id)
 UPDATE storage_transfer_items i SET status='failed',reason='parent' FROM t WHERE i.id=t.id AND i.status='pending'`, i.ID)
		return err
	}
	return r.update(ctx, r.job, i.ID, `status=$4,reason=$5,attempts=attempts+1,next_at=now()+$6*interval '1 second'`, status, code, r.retry(i.attempts, code).Seconds())
}

// createdItem stores the finished destination. For a move this row is what later
// permits the source to be trashed. Its checkpoint holds the checksum the
// engine requires, so it stays until the source is gone.
func (r *transferRun) createdItem(ctx context.Context, i *transferItem, n transferNode) error {
	status := "done"
	if r.job.move() {
		// A file stays claimed for its trash step. Settling or a new claim
		// turns running+created into verified.
		if status = "running"; i.Folder {
			status = "verified"
		}
	}
	if err := r.update(ctx, r.job, i.ID, `status=$4,created=true,dest_id=$5,dest_key=$6,dest_version=$7,dest_checksum=$8,dest_size=$9,bytes_done=GREATEST(size,0),checkpoint=CASE WHEN $4='done' THEN '' ELSE checkpoint END,reason='',attempts=0`,
		status, n.Ref.ID, n.Ref.Key, n.Version, n.Checksum, n.Size); err != nil {
		return err
	}
	i.created, i.dest, i.attempts = true, n, 0
	_, err := r.db.ExecContext(context.WithoutCancel(ctx), `UPDATE storage_transfer_jobs SET attempts=0,reason='' WHERE id=$1 AND lease=$2 AND attempts>0`, r.job.ID, r.job.lease)
	return err
}

func (r *transferRun) folder(ctx context.Context, i *transferItem) error {
	err := r.authorize(ctx, r.job)
	if err != nil {
		return r.fail(ctx, i, err)
	}
	var n transferNode
	if i.Action == "merge" {
		n, err = r.engine.Stat(ctx, r.dst, i.exist)
		if err == nil && !n.Folder {
			err = connectors.ErrTransferChanged
		}
	} else {
		n, err = r.named(ctx, i, r.job.FolderConflict, func(name string) (transferNode, error) {
			return r.engine.EnsureFolder(ctx, r.dst, i.into, name, i.key)
		})
	}
	if err != nil {
		return r.fail(ctx, i, err)
	}
	return r.createdItem(ctx, i, n)
}

// named retries with the next free name when somebody took the planned one
// after approval and the user chose to rename conflicts.
func (r *transferRun) named(ctx context.Context, i *transferItem, policy string, create func(string) (transferNode, error)) (transferNode, error) {
	n, err := create(i.TargetName)
	for try := 1; errors.Is(err, connectors.ErrCollision) && policy == "rename" && try <= 20; try++ {
		name := transferName(i.Name, try, i.Folder)
		var taken bool
		if e := r.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM storage_transfer_items WHERE job_id=$1 AND id<>$2 AND parent_id IS NOT DISTINCT FROM $3
 AND $4 IN (name,target_name))`, r.job.ID, i.ID, i.parent, name).Scan(&taken); e != nil {
			return n, e
		}
		if taken || name == i.TargetName {
			continue
		}
		// Store the name first: a restart must look for the copy under it.
		if e := r.update(ctx, r.job, i.ID, `action='rename',conflict=CASE WHEN conflict='' OR moot THEN 'duplicate' ELSE conflict END,target_name=$4,checkpoint=''`, name); e != nil {
			return n, e
		}
		i.TargetName, i.checkpoint = name, ""
		n, err = create(name)
	}
	return n, err
}

func (r *transferRun) file(i *transferItem) (transferFile, error) {
	f := transferFile{Key: i.key, Source: r.src, Dest: r.dst, Node: i.node, Parent: i.into, Name: i.TargetName, Move: r.job.move(),
		Authorize: func(ctx context.Context) error { return r.authorize(ctx, r.job) }, Throttle: r.limit.wait}
	if r.job.ForceMove { // the database runs such a job only with a recorded consent
		f.Force = i.sharedWith
	}
	if i.checkpoint != "" {
		var err error
		if f.Checkpoint, err = r.app.Repositories.StorageAccount.Box.Decrypt(i.checkpoint); err != nil {
			return f, err
		}
	}
	if i.proof != "" {
		var err error
		if f.Proof, err = r.app.Repositories.StorageAccount.Box.Decrypt(i.proof); err != nil {
			return f, err
		}
	}
	f.SaveProof = func(ctx context.Context, proof []byte) error {
		sealed := ""
		if len(proof) > 0 {
			var err error
			if sealed, err = r.app.Repositories.StorageAccount.Box.Encrypt(proof); err != nil {
				return err
			}
		}
		if err := r.update(ctx, r.job, i.ID, `proof=$4`, sealed); err != nil {
			return err
		}
		i.proof = sealed
		return nil
	}
	f.Save = func(ctx context.Context, checkpoint []byte, bytes int64) error {
		sealed, err := r.app.Repositories.StorageAccount.Box.Encrypt(checkpoint)
		if err != nil {
			return err
		}
		if err = r.update(ctx, r.job, i.ID, `checkpoint=$4,bytes_done=$5`, sealed, max(0, min(bytes, max(i.node.Size, 0)))); err != nil {
			return err
		}
		i.checkpoint = sealed
		return ctx.Err()
	}
	return f, nil
}

func (r *transferRun) item(ctx context.Context, i *transferItem) error {
	if !i.created {
		stop, err := r.copy(ctx, i)
		if err != nil || stop {
			return err
		}
	}
	if !r.job.move() {
		return nil
	}
	f, err := r.file(i)
	if err == nil {
		err = r.authorize(ctx, r.job)
	}
	if err == nil {
		err = r.engine.TrashSource(ctx, f, i.dest)
	}
	err = transferProof(i, err)
	if err != nil {
		return r.fail(ctx, i, err)
	}
	return r.update(ctx, r.job, i.ID, `status='done',reason='',checkpoint=''`)
}

func (r *transferRun) copy(ctx context.Context, i *transferItem) (stop bool, err error) {
	if err = r.authorize(ctx, r.job); err != nil {
		return true, r.fail(ctx, i, err)
	}
	if i.node.Version == "" { // a retry accepts the current source
		n, err := r.engine.Stat(ctx, r.src, i.node.Ref)
		if err == nil && n.Folder {
			err = connectors.ErrTransferChanged
		}
		if err == nil && (n.Unsupported != "" || r.job.move() && n.MoveBlocked != "" && n.MoveBlocked != "shared") {
			err = connectors.ErrNotSupported
		}
		if err == nil {
			err = r.update(ctx, r.job, i.ID, `size=$4,version=$5,checksum=$6,modified_at=$7`, n.Size, n.Version, n.Checksum, sql.NullTime{Time: n.ModifiedAt, Valid: !n.ModifiedAt.IsZero()})
		}
		if err != nil {
			return true, r.fail(ctx, i, err)
		}
		i.node = n
	}
	written := false
	if !r.dst.Pool {
		if err = r.holds.Reserve(ctx, i.key, r.job.workspace, r.dst.Account.ID, max(i.node.Size, 0)); err != nil {
			return true, r.fail(ctx, i, err)
		}
		r.holding.Store(i.key, true)
		defer func() {
			r.holding.Delete(i.key)
			r.finishHold(ctx, i.key, written)
		}()
	}
	n, err := r.named(ctx, i, r.job.FileConflict, func(name string) (transferNode, error) {
		f, err := r.file(i)
		if err != nil {
			return transferNode{}, err
		}
		f.Name = name
		f.Authorize = func(ctx context.Context) error {
			if err := r.authorize(ctx, r.job); err != nil || r.dst.Pool {
				return err
			}
			return r.holds.Confirm(ctx, i.key)
		}
		return r.engine.CopyFile(ctx, f)
	})
	if errors.Is(err, connectors.ErrCollision) && r.job.FileConflict == "skip" && ctx.Err() == nil {
		return true, r.update(ctx, r.job, i.ID, `status='skipped',reason='collision',checkpoint=''`)
	}
	if err != nil {
		return true, r.fail(ctx, i, err)
	}
	written = true
	return false, r.createdItem(ctx, i, n)
}

func (r *transferRun) finishHold(ctx context.Context, key uuid.UUID, written bool) {
	if err := r.holds.Finish(context.WithoutCancel(ctx), key, written); err != nil {
		r.app.Logger.Warn("cannot finish capacity hold", "job", r.job.ID) // it expires by itself
	}
}

// transferProof reports a trash step as done only when this transfer recorded
// it. A source that is merely gone may have been replaced or removed by others.
func transferProof(i *transferItem, err error) error {
	if err == nil && i.proof == "" || errors.Is(err, connectors.ErrMissing) {
		return connectors.ErrMoverUnconfirmed
	}
	return err
}

// emptied trashes a source folder only after everything below it was moved.
func (r *transferRun) emptied(ctx context.Context, i *transferItem) error {
	var kept, empty bool
	if err := r.db.QueryRowContext(ctx, `SELECT count(*) FILTER (WHERE status<>'done' OR reason<>'')>0,count(*)=0 FROM storage_transfer_items WHERE parent_id=$1`, i.ID).Scan(&kept, &empty); err != nil {
		return err
	}
	if empty && r.dst.Pool { // its copy is only a prefix, so nothing would be left of it
		return r.update(ctx, r.job, i.ID, `status='done',reason='empty_folder'`)
	}
	if !kept {
		f, err := r.file(i)
		if err == nil {
			err = r.authorize(ctx, r.job)
		}
		if err == nil {
			err = r.engine.TrashFolder(ctx, f)
		}
		err = transferProof(i, err)
		if err == nil {
			return r.update(ctx, r.job, i.ID, `status='done',reason=''`)
		}
		if code, final := transferReason(err); !final || code == "unconfirmed" || errors.Is(err, errTransferRole) || errors.Is(err, errTransferAccount) {
			return r.fail(ctx, i, err)
		}
	}
	return r.update(ctx, r.job, i.ID, `status='done',reason='not_empty'`)
}
