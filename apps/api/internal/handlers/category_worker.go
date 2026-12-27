package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"sync"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

type categoryScanner struct {
	store   categoryStore
	connect func(context.Context, accountWithProvider) (connectors.Connector, error)
	logger  *slog.Logger
}

func StartCategoryWorker(parent context.Context, a *app.Application) func() {
	ctx, cancel := context.WithCancel(parent)
	s := categoryScanner{store: newCategoryStore(a.DB), logger: a.Logger, connect: func(ctx context.Context, account accountWithProvider) (connectors.Connector, error) {
		// Don't take credentials from a process-local cache that could predate
		// a rotation on another server. Keep the shared OAuth refresh manager.
		r := a.Connectors
		fresh := connectors.Registry{
			GoogleClientID: r.GoogleClientID, GoogleClientSecret: r.GoogleClientSecret,
			DropboxClientID: r.DropboxClientID, DropboxClientSecret: r.DropboxClientSecret,
			OneDriveClientID: r.OneDriveClientID, OneDriveClientSecret: r.OneDriveClientSecret, OneDriveTenant: r.OneDriveTenant,
			AuthBaseURL: r.AuthBaseURL, StagingDir: r.StagingDir, Credentials: r.Credentials, Tokens: r.Tokens,
		}
		if account.Provider.Protocol == "oauth2_cloud" && r.Tokens != nil {
			credentials, err := r.Tokens.FreshFromVault(ctx, account.ID, account.Provider.Slug)
			if err != nil {
				return nil, err
			}
			fresh.Credentials = func(context.Context, uuid.UUID) ([]byte, error) { return json.Marshal(credentials) }
		}
		return fresh.CategoryConnector(ctx, connectors.AccountInput{ID: account.ID, Settings: account.Settings}, account.Provider.Protocol, account.Provider.Slug)
	}}
	done := make(chan struct{})
	go func() { defer close(done); s.run(ctx, 100*time.Millisecond) }()
	return func() {
		cancel()
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			a.Logger.Warn("category provider still draining")
		}
	}
}

type categoryJob struct {
	busy     bool
	failures int
	due      time.Time
}
type categoryResult struct {
	id    uuid.UUID
	delay time.Duration
	err   error
}

// The scheduler alone owns the queue. Grant one page per turn, never
// overlapping an account, even if its SDK ignores cancellation.
func (s categoryScanner) run(ctx context.Context, interval time.Duration) {
	const parallel = 4
	results := make(chan categoryResult, parallel)
	jobs := map[uuid.UUID]*categoryJob{}
	var accounts []accountWithProvider
	var next, active int
	var refresh time.Time
	var workers sync.WaitGroup
	defer workers.Wait()
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case result := <-results:
			active--
			job := jobs[result.id]
			job.busy = false
			if result.err != nil {
				job.failures = min(job.failures+1, 7)
				result.delay = max(result.delay, categoryRetry(job.failures, result.err))
				// Provider errors can contain secrets or file names.
				if job.failures == 1 {
					s.logger.Warn("category scan paused", "account", result.id, "reason", scanFailure(result.err))
				}
			} else {
				job.failures = 0
			}
			job.due = time.Now().Add(result.delay)
		case now := <-ticker.C:
			if !now.Before(refresh) {
				dbctx, cancel := context.WithTimeout(ctx, 5*time.Second)
				list, err := s.store.Accounts(dbctx)
				cancel()
				refresh = now.Add(10 * time.Second)
				if err != nil {
					accounts = nil
					s.logger.Warn("cannot enumerate category accounts")
					continue
				}
				current := map[uuid.UUID]*categoryJob{}
				for id, job := range jobs {
					if job.busy {
						current[id] = job
					}
				}
				for _, a := range list {
					job := jobs[a.ID]
					if job == nil {
						job = &categoryJob{}
					}
					current[a.ID] = job
				}
				accounts, jobs = list, current
			}
			if active >= parallel {
				continue
			}
			for range accounts {
				a := accounts[next%len(accounts)]
				next = (next + 1) % len(accounts)
				job := jobs[a.ID]
				if job.busy || now.Before(job.due) {
					continue
				}
				job.busy = true
				active++
				workers.Go(func() {
					delay, err := s.step(ctx, a)
					results <- categoryResult{a.ID, delay, err}
				})
				break
			}
		}
	}
}

func scanFailure(err error) string {
	if errors.Is(err, connectors.ErrCategoryQuota) {
		return "quota"
	}
	return failReason(err)
}

func categoryRetry(failures int, err error) time.Duration {
	base := 5 * time.Second
	if scanFailure(err) == "quota" || scanFailure(err) == "denied" {
		base = time.Minute
	}
	return min(15*time.Minute, base<<min(failures-1, 6))
}

func (s categoryScanner) step(ctx context.Context, a accountWithProvider) (time.Duration, error) {
	dbctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	state, err := s.store.Read(dbctx, a)
	cancel()
	if err != nil {
		return 0, err
	}
	var cp scanCheckpoint
	if err = cp.decode(state.Checkpoint); err != nil {
		return 0, s.publish(ctx, a, state, categoryBatch{Reset: true})
	}
	if state.Failure == "denied" {
		cp.After = state.UpdatedAt.Add(time.Minute)
	}
	if wait := time.Until(cp.After); wait > 0 {
		return min(wait, 15*time.Minute), nil
	}
	pagectx, stop := context.WithTimeout(ctx, 20*time.Second)
	defer stop()
	conn, err := s.connect(pagectx, a)
	var b categoryBatch
	if err == nil {
		b, err = cp.page(pagectx, a, conn, state.Generation)
	}
	if pagectx.Err() != nil {
		err = pagectx.Err()
		// A late response may have mutated the tentative checkpoint.
		cp = scanCheckpoint{}
		_ = cp.decode(state.Checkpoint)
	}
	if ctx.Err() != nil {
		return 0, ctx.Err()
	}
	if err != nil {
		if failReason(err) == "denied" {
			dbctx, cancel := context.WithTimeout(ctx, 5*time.Second)
			defer cancel()
			if e := s.store.Invalidate(dbctx, a, state); e != nil {
				return 0, e
			}
			return 0, err
		}
		if errors.Is(err, connectors.ErrCategoryCursor) && cp.Delta {
			return 0, s.publish(ctx, a, state, categoryBatch{Reset: true})
		}
		// Retry exactly the same page. A rejected continuation restarts a
		// fresh generation without deleting anything from the previous one.
		if errors.Is(err, connectors.ErrCategoryCursor) || errors.Is(err, connectors.ErrInvalidPath) || errors.Is(err, connectors.ErrMissing) {
			cp = scanCheckpoint{Failures: cp.Failures}
		}
		cp.Failures = min(cp.Failures+1, 7)
		cp.After = time.Now().Add(categoryRetry(cp.Failures, err))
		b = categoryBatch{Partial: true, Generation: state.Generation, Failure: scanFailure(err)}
	} else {
		cp.Failures = 0
		cp.After = time.Time{}
		if b.Complete {
			delay := 5 * time.Minute
			if cp.Delta {
				delay = time.Minute
				if !b.Delta {
					delay = 0
				}
			}
			cp.After = time.Now().Add(delay)
		}
		if b.Partial && len(cp.Stack) == 0 && !cp.Delta {
			cp.After = time.Now().Add(time.Minute)
		}
	}
	if !b.Reset {
		b.Checkpoint = cp.encode()
	}
	if e := s.publish(ctx, a, state, b); e != nil {
		return 0, e
	}
	return max(0, time.Until(cp.After)), err
}

func (s categoryScanner) publish(ctx context.Context, a accountWithProvider, state categoryState, b categoryBatch) error {
	dbctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	// Write checks the live account scope and revision in its transaction.
	return s.store.Write(dbctx, a, state, b)
}
