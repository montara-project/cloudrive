package handlers

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"runtime/debug"
	"sync"
	"sync/atomic"
	"time"

	"cloudrive/api/internal/app"
	"github.com/google/uuid"
)

const (
	transferJobs       = 4 // per process
	transferPerSpace   = 2 // running jobs per workspace, across replicas
	transferFiles      = 3 // files at once within a job
	transferAttempts   = 6
	transferQuotaWaits = 60 // about a day: Google resets its upload limit daily
)

// StartTransferWorker runs queued jobs until the returned stop is called.
// Work in progress keeps its checkpoint and continues after a restart.
func StartTransferWorker(parent context.Context, a *app.Application) func() {
	t, err := newTransferCenter(a)
	if err != nil {
		a.Logger.Warn("transfer worker disabled")
		return func() {}
	}
	ctx, cancel := context.WithCancel(parent)
	done := make(chan struct{})
	go func() { defer close(done); t.work(ctx, time.Second) }()
	return func() {
		cancel()
		select {
		case <-done:
		case <-time.After(10 * time.Second):
			a.Logger.Warn("transfer provider still draining")
		}
	}
}

func (t *transferCenter) work(ctx context.Context, interval time.Duration) {
	var jobs sync.WaitGroup
	defer jobs.Wait()
	slots := make(chan struct{}, transferJobs)
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		for len(slots) < transferJobs && ctx.Err() == nil {
			j, err := t.claim(ctx)
			if err != nil && ctx.Err() == nil {
				t.app.Logger.Warn("cannot claim transfer", "error", err)
			}
			if j == nil {
				break
			}
			slots <- struct{}{}
			jobs.Go(func() { defer func() { <-slots }(); t.runJob(ctx, j) })
		}
	}
}

// claim leases one due job. Jobs into the same destination run one at a time,
// so that they cannot both create a name Google would accept twice. A restore
// writes to the source, so it runs alone on both of its accounts.
// shortcut: a nested shared folder reached through two accounts is not
// detected, add a per-folder lock if duplicate names appear there.
func (t *transferCenter) claim(ctx context.Context) (*TransferJob, error) {
	tx, err := t.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtext('storage_transfer_claim'))`); err != nil {
		return nil, err
	}
	var id uuid.UUID
	err = tx.QueryRowContext(ctx, `UPDATE storage_transfer_jobs SET lease=gen_random_uuid(),lease_until=now()+$1*interval '1 second',updated_at=clock_timestamp(),
 bytes_per_second=0,status=CASE WHEN status='queued' THEN 'running' ELSE status END,
 started_at=CASE WHEN status='queued' THEN COALESCE(started_at,now()) ELSE started_at END
 WHERE id=(SELECT j.id FROM storage_transfer_jobs j WHERE j.lease_until<=now()
 AND (j.status IN ('scanning','queued','running') AND j.next_at<=now() OR j.status='canceled' AND j.finished_at IS NULL)
 AND (j.status='canceled' OR (SELECT count(*) FROM storage_transfer_jobs o WHERE o.workspace_id=j.workspace_id AND o.lease_until>now())<$2
  AND (j.status='scanning' OR NOT EXISTS(SELECT FROM storage_transfer_jobs o WHERE o.lease_until>now() AND o.status<>'scanning'
   AND (o.dest_account_id=j.dest_account_id OR o.dest_virtual_pool_id=j.dest_virtual_pool_id OR o.dest_shared_pool_id=j.dest_shared_pool_id OR o.dest_id<>'' AND o.dest_id=j.dest_id
    OR 'restore' IN (o.operation,j.operation) AND ARRAY[o.source_account_id,o.dest_account_id] && ARRAY[j.source_account_id,j.dest_account_id]))))
 ORDER BY j.updated_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id`, transferLease.Seconds(), transferPerSpace).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	// A crashed worker leaves items running. Their checkpoint is still valid.
	if _, err = tx.ExecContext(ctx, `UPDATE storage_transfer_items SET status=CASE WHEN created THEN 'verified' ELSE 'pending' END WHERE job_id=$1 AND status='running'`, id); err != nil {
		return nil, err
	}
	j, err := scanTransferJob(tx.QueryRowContext(ctx, transferJobSelect+"WHERE j.id=$1", id))
	if err != nil {
		return nil, err
	}
	return j, tx.Commit()
}

type transferRun struct {
	*transferCenter
	job      *TransferJob
	src, dst transferEndpoint
	limit    transferLimit
	holding  sync.Map // item key of every active capacity hold
}

func (t *transferCenter) runJob(parent context.Context, j *TransferJob) {
	ctx, stop := context.WithCancelCause(parent)
	r := &transferRun{transferCenter: t, job: j}
	r.limit.set(j.BandwidthBPS)
	beat := make(chan struct{})
	go func() { defer close(beat); r.heartbeat(ctx, stop) }()
	err := func() (err error) {
		defer func() {
			if p := recover(); p != nil {
				t.app.Logger.Error("transfer panic", "job", j.ID, "panic", fmt.Sprint(p), "stack", string(debug.Stack()))
				err = errTransferPanic
			}
		}()
		if j.Status == "canceled" {
			return r.abandon(ctx)
		}
		if err := r.authorize(ctx, j); err != nil {
			return err
		}
		if r.src, err = t.endpoint(ctx, j.workspace, j.Source.AccountID, j.sourceEpoch); err != nil {
			return err
		}
		if j.Operation == "restore" { // the copy stays as it is, even if its account is gone
			return r.transfer(ctx)
		}
		if r.dst, err = t.target(ctx, j.workspace, j.user.UUID, j.place(), j.destEpoch); err != nil {
			return err
		}
		if j.Status == "scanning" {
			return t.scan(ctx, j, r.src, r.dst)
		}
		return r.transfer(ctx)
	}()
	// The lease outlives the work: only now can another worker take the job.
	if ctx.Err() != nil {
		err = context.Cause(ctx)
	}
	stop(nil)
	<-beat
	if e := t.settle(j, err); e != nil {
		// The lease expires and the job continues from its stored state.
		t.app.Logger.Warn("cannot store transfer result", "job", j.ID, "error", e)
	}
}

var (
	errTransferPanic = errors.New("transfer panic")
	errTransferLater = errors.New("items wait for a retry")
)

// settle releases the job and records how this run ended.
func (t *transferCenter) settle(j *TransferJob, cause error) error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	tx, err := t.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var status string
	var attempts int
	err = tx.QueryRowContext(ctx, `UPDATE storage_transfer_jobs SET lease=NULL,lease_until='-infinity',bytes_per_second=0,updated_at=clock_timestamp()
 WHERE id=$1 AND lease=$2 RETURNING status,attempts`, j.ID, j.lease).Scan(&status, &attempts)
	if errors.Is(err, sql.ErrNoRows) {
		return nil // taken over; the new owner decides
	}
	if err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE storage_transfer_items SET status=CASE WHEN created THEN 'verified' ELSE 'pending' END WHERE job_id=$1 AND status='running'`, j.ID); err != nil {
		return err
	}
	set := func(query string, args ...any) error {
		_, err := tx.ExecContext(ctx, `UPDATE storage_transfer_jobs SET `+query+` WHERE id=$1`, append([]any{j.ID}, args...)...)
		return err
	}
	code, final := transferReason(cause)
	limit := transferAttempts
	if code == "quota" {
		limit = transferQuotaWaits
	}
	switch {
	case status == "canceled":
		if j.Status == "canceled" {
			err = set(`finished_at=now()`)
		}
	case status != j.Status || errors.Is(cause, context.Canceled) || errors.Is(cause, errTransferStopped):
		// Paused, moved on by the scan, or shutting down.
	case errors.Is(cause, errTransferLater):
		err = set(`next_at=COALESCE((SELECT min(next_at) FROM storage_transfer_items WHERE job_id=$1 AND status IN ('pending','verified') AND next_at>now()),now()+interval '5 seconds')`)
	case cause == nil:
		err = set(`status=CASE WHEN EXISTS(SELECT FROM storage_transfer_items WHERE job_id=$1 AND status='failed') THEN 'completed_with_errors' ELSE 'completed' END,
 reason='',next_at='-infinity',finished_at=now()`)
	case final || errors.Is(cause, errTransferPanic) || attempts+1 >= limit:
		if errors.Is(cause, errTransferPanic) {
			code = "internal"
		}
		err = set(`status='failed',reason=$2,finished_at=now()`, code)
	default:
		err = set(`reason=$2,attempts=attempts+1,next_at=now()+$3*interval '1 second'`, code, t.retry(attempts, code).Seconds())
	}
	if err != nil {
		return err
	}
	return tx.Commit()
}

// heartbeat keeps the lease and capacity holds, publishes speed, and stops
// the run after a pause, a cancel or a takeover.
func (r *transferRun) heartbeat(ctx context.Context, stop context.CancelCauseFunc) {
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	alive, extended, speed := time.Now(), time.Now(), 0.0
	for {
		start := time.Now()
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		speed = speed*0.6 + 0.4*float64(r.limit.moved.Swap(0))/time.Since(start).Seconds()
		dbctx, cancel := context.WithTimeout(ctx, 10*time.Second)
		var bps *int64
		err := r.db.QueryRowContext(dbctx, `UPDATE storage_transfer_jobs SET lease_until=now()+$4*interval '1 second',bytes_per_second=$5
 WHERE id=$1 AND lease=$2 AND lease_until>now() AND status=$3 RETURNING bandwidth_bps`, r.job.ID, r.job.lease, r.job.Status, transferLease.Seconds(), int64(speed)).Scan(&bps)
		cancel()
		switch {
		case err == nil:
			alive = time.Now()
			r.limit.set(bps)
		case errors.Is(err, sql.ErrNoRows) && r.job.Status == "scanning":
			return // the scan itself moved the job to review
		case errors.Is(err, sql.ErrNoRows) || time.Since(alive) > transferLease*2/3:
			stop(errTransferStopped)
			return
		}
		if time.Since(extended) > 5*time.Minute {
			extended = time.Now()
			r.holding.Range(func(key, _ any) bool {
				_ = r.holds.Extend(ctx, key.(uuid.UUID)) // an expired hold fails its Confirm
				return true
			})
		}
	}
}

// abandon closes open upload sessions of a canceled job. Finished copies stay.
// A source whose trash step was interrupted is put back, because the item was
// not moved. When that fails its proof stays, so the user can still undo it.
func (r *transferRun) abandon(ctx context.Context) error {
	src, srcErr := r.endpoint(ctx, r.job.workspace, r.job.Source.AccountID, r.job.sourceEpoch)
	dst, dstErr := r.target(ctx, r.job.workspace, r.job.user.UUID, r.job.place(), r.job.destEpoch)
	if srcErr == nil && dstErr == nil {
		r.src, r.dst = src, dst
		rows, err := r.db.QueryContext(ctx, transferItemSelect+`WHERE i.job_id=$1 AND (i.checkpoint<>'' AND NOT i.created OR i.proof<>'' AND i.status IN ('running','verified')) ORDER BY i.depth,i.id`, r.job.ID)
		open, err := collectTransfers(rows, err, scanTransferItem)
		if err != nil {
			return err
		}
		for _, i := range open {
			f, err := r.file(i)
			switch {
			case err != nil:
			case !i.created:
				err = r.engine.Abandon(ctx, f)
			default:
				f.Dest = transferEndpoint{}
				if err = r.engine.RestoreSource(ctx, f); err == nil {
					err = f.SaveProof(ctx, nil)
				}
			}
			if err != nil { // the provider expires a session by itself
				r.app.Logger.Warn("cannot close transfer step", "job", r.job.ID)
			}
		}
	}
	_, err := r.db.ExecContext(ctx, `UPDATE storage_transfer_items SET checkpoint='',status=CASE WHEN created THEN status ELSE 'skipped' END,
 reason=CASE WHEN created THEN reason ELSE 'canceled' END WHERE job_id=$1 AND status IN ('pending','running','verified')
 AND EXISTS(SELECT FROM storage_transfer_jobs WHERE id=$1 AND lease=$2)`, r.job.ID, r.job.lease)
	return err
}

// transferLimit spaces reads to the job's bandwidth and counts them.
type transferLimit struct {
	bps, moved atomic.Int64
	mu         sync.Mutex
	next       time.Time
}

func (l *transferLimit) set(bps *int64) {
	if bps == nil {
		l.bps.Store(0)
	} else {
		l.bps.Store(*bps)
	}
}

func (l *transferLimit) wait(ctx context.Context, n int) error {
	l.moved.Add(int64(n))
	bps := l.bps.Load()
	if bps == 0 {
		return ctx.Err()
	}
	l.mu.Lock()
	now := time.Now()
	if l.next.Before(now) {
		l.next = now
	}
	l.next = l.next.Add(time.Duration(float64(n) / float64(bps) * float64(time.Second)))
	delay := l.next.Sub(now)
	l.mu.Unlock()
	timer := time.NewTimer(delay)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}
