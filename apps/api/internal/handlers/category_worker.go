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
			AuthBaseURL: r.AuthBaseURL, StagingDir: r.StagingDir, AllowPrivateEndpoints: r.AllowPrivateEndpoints, Credentials: r.Credentials, Tokens: r.Tokens,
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
	epoch    uuid.UUID
	control  int64
	failures int
	due      time.Time
}

const (
	categoryParallel    = 8
	categoryProviderMax = 6 // leave room for another provider even at saturation
)

// Only the scheduler mutates provider state. Keep independent cursors so
// skipping a saturated provider cannot advance its waiting accounts.
type categoryProvider struct {
	queues              [2][]accountWithProvider
	next                [2]int
	turn, active, limit int
	successes, quotas   int
	resume              time.Time
}

type categorySample struct {
	latency time.Duration
	err     error
}

func (p *categoryProvider) observe(now time.Time, sample categorySample) {
	if sample.latency == 0 || now.Before(p.resume) {
		return
	}
	switch {
	case scanFailure(sample.err) == "quota":
		// Count one strike per burst, even with several requests in flight.
		p.quotas = min(p.quotas+1, 5)
		p.resume = now.Add(categoryRetry(p.quotas, sample.err))
		p.limit, p.successes = 1, 0
	case errors.Is(sample.err, context.DeadlineExceeded) || sample.latency >= 5*time.Second:
		// Keep two slots for slow accounts unless probing after quota.
		p.limit, p.successes = min(p.limit, max(2, p.limit/2)), 0
	case sample.err != nil:
		p.successes = 0
	default:
		p.quotas = 0
		// Grow by one after a full window of successful pages below the slow threshold.
		p.successes++
		if p.successes >= p.limit {
			p.limit, p.successes = min(categoryProviderMax, p.limit+1), 0
		}
	}
}

func (p *categoryProvider) take(jobs map[uuid.UUID]*categoryJob, now time.Time) (accountWithProvider, bool) {
	if p.active < p.limit && !now.Before(p.resume) {
		// Prefer first scans 3:1, borrowing idle slots in either direction.
		lane := 0
		if p.turn == 3 {
			lane = 1
		}
		for range 2 {
			if a, ok := nextCategory(p.queues[lane], &p.next[lane], jobs, now); ok {
				p.turn = (p.turn + 1) % 4
				p.active++
				return a, true
			}
			lane = 1 - lane
		}
	}
	return accountWithProvider{}, false
}

type categoryResult struct {
	job      *categoryJob
	provider *categoryProvider
	sample   categorySample
	id       uuid.UUID
	delay    time.Duration
	err      error
}

// The scheduler alone owns the queue. Grant one page per turn, never
// overlapping an account, even if its SDK ignores cancellation.
func (s categoryScanner) run(ctx context.Context, interval time.Duration) {
	results := make(chan categoryResult, categoryParallel)
	jobs := map[uuid.UUID]*categoryJob{}
	providers := map[string]*categoryProvider{}
	var ready []*categoryProvider
	var active, turn int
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
			result.provider.active--
			result.provider.observe(time.Now(), result.sample)
			job := jobs[result.id]
			job.busy = false
			// A refresh may have observed a control during this page.
			// Preserve provider quota feedback, discard the old account delay.
			if result.job != job {
				continue
			}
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
					ready = nil
					s.logger.Warn("cannot enumerate category accounts")
					continue
				}
				current := map[uuid.UUID]*categoryJob{}
				for id, job := range jobs {
					if job.busy {
						current[id] = job
					}
				}
				ready = nil

				for _, p := range providers {
					p.queues = [2][]accountWithProvider{}
				}
				for _, a := range list {
					lane := 0
					if a.indexed {
						lane = 1
					}
					slug := a.Provider.Slug
					p := providers[slug]
					if p == nil {
						p = &categoryProvider{limit: 4}
						providers[slug] = p
					}
					if len(p.queues[0])+len(p.queues[1]) == 0 {
						ready = append(ready, p)
					}
					p.queues[lane] = append(p.queues[lane], a.accountWithProvider)
					job := jobs[a.ID]
					if job == nil || job.epoch != a.epoch || job.control != a.control {
						job = &categoryJob{epoch: a.epoch, control: a.control, busy: job != nil && job.busy}
					}
					if a.wake && !job.busy && job.failures == 0 {
						job.due = time.Time{}
					}
					current[a.ID] = job
				}
				jobs = current
				for slug, p := range providers {
					if len(p.queues[0])+len(p.queues[1]) == 0 && p.active == 0 && !now.Before(p.resume) {
						delete(providers, slug)
					}
				}
			}
			// Round robin across providers. Stop after one empty pass.
			for skipped := 0; skipped < len(ready) && active < categoryParallel && ctx.Err() == nil; {
				p := ready[turn%len(ready)]
				turn = (turn + 1) % len(ready)
				a, ok := p.take(jobs, now)
				if !ok {
					skipped++
					continue
				}
				skipped = 0
				job := jobs[a.ID]
				job.busy = true
				active++
				workers.Go(func() {
					r := categoryResult{id: a.ID, provider: p, job: job}
					r.delay, r.err = s.step(ctx, a, &r.sample)
					results <- r
				})
			}
		}
	}
}

func nextCategory(queue []accountWithProvider, next *int, jobs map[uuid.UUID]*categoryJob, now time.Time) (accountWithProvider, bool) {
	for range queue {
		a := queue[*next%len(queue)]
		*next = (*next + 1) % len(queue)
		job := jobs[a.ID]
		if !job.busy && !now.Before(job.due) {
			return a, true
		}
	}
	return accountWithProvider{}, false
}

// Larger full scans rewrite more generation markers. Space them out by
// page count, capped so quiet accounts still reconcile within six hours.
func categoryRescan(pages int) time.Duration {
	return 5*time.Minute + time.Duration(min(max(pages-10, 0), 710))*30*time.Second
}

func scanFailure(err error) string {
	if errors.Is(err, connectors.ErrCategoryQuota) || errors.Is(err, connectors.ErrGoogleQuota) {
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

func (s categoryScanner) step(ctx context.Context, a accountWithProvider, sample *categorySample) (time.Duration, error) {
	dbctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	state, err := s.store.Read(dbctx, a)
	if err == nil && state.Paused {
		cancel()
		return 10 * time.Second, nil
	}
	if pg, ok := s.store.(postgresCategories); ok && err == nil && fullGoogleRoot(a) {
		state, err = pg.nextGoogle(dbctx, a, state)
	}
	cancel()
	if err != nil {
		return 0, err
	}
	var cp scanCheckpoint
	if err = cp.decode(state.Checkpoint); err != nil {
		return 0, s.publish(ctx, a, state, categoryBatch{Reset: true})
	}
	// PostgreSQL persists the same deadline alongside the opaque checkpoint.
	// Manual controls can bring it forward without rewriting provider cursors.
	if state.Scheduled || !state.Due.IsZero() {
		cp.After = state.Due
	} else if state.Failure == "denied" {
		cp.After = state.UpdatedAt.Add(time.Minute)
	}
	if wait := time.Until(cp.After); wait > 0 {
		return min(wait, 15*time.Minute), nil
	}
	pagectx, stop := context.WithTimeout(ctx, 20*time.Second)
	defer stop()
	started := time.Now()
	conn, err := s.connect(pagectx, a)
	connectFailed := err != nil
	var b categoryBatch
	if err == nil {
		pagectx = connectors.WithCategoryScope(pagectx, state.Scope)
		b, err = cp.page(pagectx, a, conn, state)
	}
	if pagectx.Err() != nil {
		err = pagectx.Err()
		// A late response may have mutated the tentative checkpoint.
		cp = scanCheckpoint{}
		_ = cp.decode(state.Checkpoint)
	}
	// Exclude checkpoint waits and database latency from provider feedback.
	*sample = categorySample{latency: time.Since(started), err: err}
	if ctx.Err() != nil {
		return 0, ctx.Err()
	}
	if err != nil {
		// drives.list may be forbidden while files.list remains authorized.
		// Persist discovery backoff separately and let the user stream run.
		accountDenied := connectFailed || errors.Is(err, connectors.ErrGoogleAccountDenied)
		if failReason(err) == "denied" && (!state.Discovery || accountDenied) {
			dbctx, cancel := context.WithTimeout(ctx, 5*time.Second)
			defer cancel()
			if accountDenied {
				state.DriveID = ""
			}
			state.Discovery = false
			if e := s.store.Invalidate(dbctx, a, state); e != nil {
				return 0, e
			}
			if state.DriveID != "" {
				return 0, nil
			}
			return 0, err
		}
		if errors.Is(err, connectors.ErrCategoryCursor) && cp.Delta {
			if state.Scheduled {
				return 0, s.publish(ctx, a, state, categoryBatch{Restart: true, Generation: state.Generation})
			}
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
			delay := categoryRescan(b.Pages)
			if state.Discovery {
				delay = time.Minute
			}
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
		saved := cp
		if state.Scheduled || !state.Due.IsZero() {
			// The store keeps this deadline. Leave idle checkpoints identical.
			saved.After = time.Time{}
		}
		b.Checkpoint = saved.encode()
		b.After, b.Watermark = cp.After, cp.Watermark
	}
	if e := s.publish(ctx, a, state, b); e != nil {
		return 0, e
	}
	// Re-evaluate sibling streams immediately. The persisted next_at
	// gates only this stream. Quota still backs off the whole provider.
	if state.Scheduled && scanFailure(err) != "quota" {
		return 0, nil
	}
	return max(0, time.Until(cp.After)), err
}

func (s categoryScanner) publish(ctx context.Context, a accountWithProvider, state categoryState, b categoryBatch) error {
	dbctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	// Write checks the live account scope and revision in its transaction.
	return s.store.Write(dbctx, a, state, b)
}
