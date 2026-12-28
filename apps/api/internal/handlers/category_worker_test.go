package handlers

import (
	"context"
	"errors"
	"log/slog"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

type scanTestStore struct {
	categoryStore
	state    categoryState
	writes   []categoryBatch
	denied   bool
	accounts []categoryAccount
}

func (s *scanTestStore) Accounts(context.Context) ([]categoryAccount, error) {
	return s.accounts, nil
}
func (s *scanTestStore) Read(context.Context, accountWithProvider) (categoryState, error) {
	return s.state, nil
}
func (s *scanTestStore) Write(_ context.Context, _ accountWithProvider, state categoryState, b categoryBatch) error {
	if state.Revision != s.state.Revision {
		return errors.New("stale")
	}
	s.writes = append(s.writes, b)
	s.state = categoryState{Generation: b.Generation, Checkpoint: b.Checkpoint, Revision: state.Revision + 1}
	return nil
}
func (s *scanTestStore) Invalidate(context.Context, accountWithProvider, categoryState) error {
	s.denied = true
	return nil
}

type scanProvider struct {
	connectors.Connector
	list   func(string, string) (connectors.ListPage, error)
	google func(string, string, bool) (connectors.GoogleCategoryPage, error)
}

func (p scanProvider) ListObjects(_ context.Context, prefix, _, token string, _ int) (connectors.ListPage, error) {
	return p.list(prefix, token)
}
func (p scanProvider) CategoryGoogle(_ context.Context, token, mark string, delta bool) (connectors.GoogleCategoryPage, error) {
	return p.google(token, mark, delta)
}
func (p scanProvider) scanner(s categoryStore) categoryScanner {
	return categoryScanner{store: s, connect: func(context.Context, accountWithProvider) (connectors.Connector, error) { return p, nil }}
}

func TestCategoryWorkerResume(t *testing.T) {
	store := &scanTestStore{}
	a := accountWithProvider{}
	a.ID = uuid.New()
	var calls int
	provider := scanProvider{list: func(dir, token string) (connectors.ListPage, error) {
		calls++
		switch calls {
		case 1:
			return connectors.ListPage{CommonPrefixes: []string{"sub/"}, IsTruncated: true, NextContinuationToken: "second"}, nil
		case 2, 3:
			if dir != "sub/" || token != "" {
				t.Fatal(dir, token)
			}
			if calls == 2 {
				return connectors.ListPage{}, context.DeadlineExceeded
			}
			return connectors.ListPage{Objects: []connectors.Object{{Key: "sub/name.jpg"}}}, nil
		default:
			if dir != "" || token != "second" {
				t.Fatal(dir, token)
			}
			return connectors.ListPage{}, nil
		}
	}}
	for i := range 5 {
		_, err := provider.scanner(store).step(t.Context(), a, &categorySample{})
		if (i == 1) != errors.Is(err, context.DeadlineExceeded) {
			t.Fatal(i, err)
		}
		if i == 2 {
			if calls != 2 || len(store.writes) != 2 {
				t.Fatal("restart skipped backoff")
			}
			var cp scanCheckpoint
			if err := cp.decode(store.state.Checkpoint); err != nil {
				t.Fatal(err)
			}
			cp.After = time.Time{}
			store.state.Checkpoint = cp.encode()
		}
	}
	if len(store.writes) != 4 || len(store.writes[2].Files) != 1 || store.writes[1].Failure != "timeout" {
		t.Fatal(store.writes)
	}
	for i, b := range store.writes {
		if b.Complete != (i == 3) || b.Generation != store.writes[0].Generation || b.Generation == uuid.Nil {
			t.Fatal(i, b)
		}
	}
}

func TestCategoryWorkerPartial(t *testing.T) {
	for _, bad := range []string{"wrong/parent/", strings.Repeat("a", 129<<10) + "/"} {
		p := scanProvider{list: func(_, token string) (connectors.ListPage, error) {
			if token == "" {
				return connectors.ListPage{CommonPrefixes: []string{bad}, IsTruncated: true, NextContinuationToken: "p"}, nil
			}
			return connectors.ListPage{}, nil
		}}
		s := &scanTestStore{}
		for range 2 {
			if _, err := p.scanner(s).step(t.Context(), accountWithProvider{}, &categorySample{}); err != nil {
				t.Fatal(err)
			}
		}
		for _, b := range s.writes {
			if b.Complete || !b.Partial || b.Reset {
				t.Fatal("unsafe sweep")
			}
		}
	}
}

func TestCategoryWorkerGoogle(t *testing.T) {
	a := accountWithProvider{}
	a.Provider.Slug = "google_drive"
	for _, event := range []string{"file", "new folder", "folder deleted", "folder renamed", "expired", "quota", "denied", "incomplete"} {
		t.Run(event, func(t *testing.T) {
			s := &scanTestStore{}
			p := scanProvider{google: func(token, mark string, delta bool) (connectors.GoogleCategoryPage, error) {
				if !delta {
					return connectors.GoogleCategoryPage{Ancestors: []string{"parent"}, Watermark: "before", MetadataPage: connectors.MetadataPage{Partial: event == "incomplete"}}, nil
				}
				if mark != "before" || token != "" {
					t.Fatal(mark, token)
				}
				page := connectors.GoogleCategoryPage{Watermark: "after"}
				switch event {
				case "new folder":
					page.ChangedFolders = []string{"new"}
				case "folder deleted":
					page.Removed = []string{"parent"}
				case "folder renamed":
					page.ChangedFolders = []string{"parent"}
				case "expired":
					return page, connectors.ErrCategoryCursor
				case "quota":
					return page, connectors.ErrGoogleQuota
				case "denied":
					return page, connectors.ErrDenied
				default:
					page.Removed = []string{"file"}
				}
				return page, nil
			}}
			if _, err := p.scanner(s).step(t.Context(), a, &categorySample{}); err != nil {
				t.Fatal(err)
			}
			if s.writes[0].Complete == (event == "incomplete") {
				t.Fatal("bad coverage")
			}
			delay, err := p.scanner(s).step(t.Context(), a, &categorySample{})
			b := s.writes[len(s.writes)-1]
			switch event {
			case "new folder":
				if b.Reset || b.Failure != "" || b.Complete || delay > 0 {
					t.Fatal(b, err)
				}
			case "denied":
				if !s.denied || len(s.writes) != 1 {
					t.Fatal("denial ignored")
				}
			case "quota":
				if s.denied || b.Failure != "quota" || b.Complete || delay < 59*time.Second {
					t.Fatal("quota lost")
				}
			case "file":
				if !b.Delta || !b.Complete || len(b.Removed) != 1 || err != nil {
					t.Fatal(b, err)
				}
			case "incomplete":
				if !b.Partial || b.Complete || b.Reset {
					t.Fatal(b)
				}
			default:
				if !b.Reset || err != nil {
					t.Fatal(event, err)
				}
			}
		})
	}
}

func TestCategoryWorkerFairCancel(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	s := &scanTestStore{accounts: make([]categoryAccount, 200)}
	for i := range s.accounts {
		s.accounts[i].ID = uuid.New()
	}
	seen := make(chan uuid.UUID, 201)
	scanner := categoryScanner{store: s, logger: slog.New(slog.DiscardHandler), connect: func(ctx context.Context, a accountWithProvider) (connectors.Connector, error) {
		seen <- a.ID
		if a.ID == s.accounts[0].ID {
			<-ctx.Done()
			return nil, ctx.Err()
		}
		// Stop at read-only error in this concurrency fixture.
		return nil, context.Canceled
	}}
	scanner.store = readOnlyScanStore{s}
	done := make(chan struct{})
	go func() { defer close(done); scanner.run(ctx, time.Millisecond) }()
	ids := map[uuid.UUID]bool{}
	deadline := time.After(4 * time.Second)
	for len(ids) < 200 {
		select {
		case id := <-seen:
			if ids[id] {
				t.Fatal("unfair dispatch")
			}
			ids[id] = true
		case <-deadline:
			t.Fatal("starvation", len(ids))
		}
	}
	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("shutdown blocked")
	}
}

type readOnlyScanStore struct{ *scanTestStore }

func (readOnlyScanStore) Write(context.Context, accountWithProvider, categoryState, categoryBatch) error {
	return nil
}

func TestCategoryWorkerTerminalGaps(t *testing.T) {
	for _, err := range []error{connectors.ErrDenied, connectors.ErrMissing} {
		store := &scanTestStore{}
		p := scanProvider{list: func(dir, token string) (connectors.ListPage, error) {
			switch dir {
			case "":
				return connectors.ListPage{CommonPrefixes: []string{"bad/", "../", "bad\\name/", "good/"}, Objects: []connectors.Object{{Key: "bad//key"}, {Key: "ok.jpg"}}}, nil
			case "bad/":
				return connectors.ListPage{}, err
			case "good/":
				return connectors.ListPage{Objects: []connectors.Object{{Key: "good/x.jpg"}}}, nil
			default:
				t.Fatal(dir)
				return connectors.ListPage{}, nil
			}
		}}
		var delay time.Duration
		for range 3 {
			var e error
			delay, e = p.scanner(store).step(t.Context(), accountWithProvider{}, &categorySample{})
			if e != nil {
				t.Fatal(e)
			}
		}
		w := store.writes
		if store.denied || len(w) != 3 || len(w[0].Files) != 1 || w[1].DropPrefix != "bad/" || !w[2].Complete || !w[2].Excluded || w[2].Failure != "" || len(w[2].Files) != 1 || delay < 4*time.Minute {
			t.Fatal(w, delay)
		}
	}
	store := &scanTestStore{}
	root := scanProvider{list: func(string, string) (connectors.ListPage, error) { return connectors.ListPage{}, connectors.ErrDenied }}
	if _, err := root.scanner(store).step(t.Context(), accountWithProvider{}, &categorySample{}); !errors.Is(err, connectors.ErrDenied) || !store.denied {
		t.Fatal("root denial")
	}
}

func TestCategoryWorkerPriority(t *testing.T) {
	if categoryRescan(1) != 5*time.Minute || categoryRescan(100) <= categoryRescan(10) || categoryRescan(1000) != 6*time.Hour {
		t.Fatal("rescan delay")
	}
	s := &scanTestStore{accounts: make([]categoryAccount, 300)}
	indexed := map[uuid.UUID]bool{}
	for i := range s.accounts {
		a := &s.accounts[i]
		a.ID = uuid.New()
		a.Provider.Slug = []string{"first", "second"}[i%2]
		a.indexed = i < 150
		indexed[a.ID] = a.indexed
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	seen := make(chan uuid.UUID, 8)
	scanner := categoryScanner{store: readOnlyScanStore{s}, logger: slog.New(slog.DiscardHandler), connect: func(ctx context.Context, a accountWithProvider) (connectors.Connector, error) {
		seen <- a.ID
		<-ctx.Done()
		return nil, ctx.Err()
	}}
	done := make(chan struct{})
	go func() { defer close(done); scanner.run(ctx, 10*time.Millisecond) }()
	refreshes := 0
	deadline := time.After(time.Second)
	for range 8 {
		select {
		case id := <-seen:
			if indexed[id] {
				refreshes++
			}
		case <-deadline:
			t.Fatal("slots not filled")
		}
	}
	cancel()
	<-done
	if refreshes != 2 {
		t.Fatal("expected six initial scans and two refreshes", refreshes)
	}
}

func TestCategoryWorkerFeedback(t *testing.T) {
	now := time.Now()
	p := categoryProvider{limit: 4}
	observe := func(latency time.Duration, err error, want int) {
		t.Helper()
		p.observe(now, categorySample{latency, err})
		if p.limit != want {
			t.Fatalf("limit %d, want %d", p.limit, want)
		}
	}
	observe(5*time.Second, nil, 2)
	observe(time.Millisecond, context.DeadlineExceeded, 2)
	observe(0, nil, 2) // deferred checkpoint
	observe(time.Millisecond, connectors.ErrDenied, 2)
	// Recover one slot per full window, even for multi-second pages.
	for limit := 2; limit < categoryProviderMax; limit++ {
		for range limit - 1 {
			observe(2*time.Second, nil, limit)
		}
		observe(2*time.Second, nil, limit+1)
	}
	observe(5*time.Second, nil, 3)
	for i, quota := range []error{connectors.ErrCategoryQuota, connectors.ErrGoogleQuota} {
		observe(time.Millisecond, quota, 1)
		observe(time.Millisecond, nil, 1) // in-flight completion during cooldown
		observe(time.Millisecond, quota, 1)
		if p.resume.Sub(now) != time.Minute<<i {
			t.Fatal("wrong cooldown", p.resume.Sub(now))
		}
		now = p.resume
	}
	observe(time.Millisecond, nil, 2)
	if p.quotas != 0 {
		t.Fatal("quota not cleared")
	}
	for range 100 {
		p.observe(now, categorySample{latency: time.Millisecond})
	}
	if p.limit != categoryProviderMax {
		t.Fatal("growth or cap", p.limit)
	}
}

func TestCategoryWorkerProviderIsolation(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		store := &scanTestStore{accounts: make([]categoryAccount, 300)}
		for i := range store.accounts {
			a := &store.accounts[i]
			a.ID = uuid.New()
			a.Provider.Slug = []string{"limited", "healthy", "other"}[i/100]
			a.indexed = i%2 == 0
		}
		var mu sync.Mutex
		seen := map[uuid.UUID]int{}
		active := map[string]int{}
		peak, total, limited := 0, 0, 0
		start := time.Now()
		scanner := categoryScanner{store: readOnlyScanStore{store}, logger: slog.New(slog.DiscardHandler), connect: func(ctx context.Context, a accountWithProvider) (connectors.Connector, error) {
			slug := a.Provider.Slug
			mu.Lock()
			active[slug]++
			total++
			peak = max(peak, total)
			if active[slug] > categoryProviderMax || total > categoryParallel {
				t.Error("cap exceeded")
			}
			if slug == "limited" {
				limited++
			}
			seen[a.ID]++
			if seen[a.ID] > 1 && (slug != "limited" || seen[a.ID] > 2 || time.Since(start) < time.Minute) {
				t.Error("early duplicate")
			}
			mu.Unlock()
			defer func() { mu.Lock(); total--; active[slug]--; mu.Unlock() }()
			time.Sleep(150 * time.Millisecond)
			if slug == "limited" && time.Since(start) < time.Minute {
				return nil, connectors.ErrGoogleQuota
			}
			return scanProvider{list: func(string, string) (connectors.ListPage, error) { return connectors.ListPage{}, nil }}, nil
		}}
		done := make(chan struct{})
		go func() { defer close(done); scanner.run(ctx, 100*time.Millisecond) }()
		time.Sleep(59 * time.Second)
		synctest.Wait()
		mu.Lock()
		before, unique, high := limited, len(seen), peak
		mu.Unlock()
		if before != 3 || unique != 203 || high != categoryParallel {
			t.Fatalf("limited=%d unique=%d peak=%d", before, unique, high)
		}
		time.Sleep(15 * time.Second)
		cancel()
		<-done
		if len(seen) != 300 || limited != 103 || total != 0 {
			t.Fatalf("recovery unique=%d limited=%d active=%d", len(seen), limited, total)
		}
	})
}

func TestCategoryWorkerFullCursorRetry(t *testing.T) {
	var a accountWithProvider
	a.Provider.Slug = "google_drive"
	store := &scanTestStore{}
	old := uuid.New()
	store.state.Generation = old
	store.state.Checkpoint = scanCheckpoint{Stack: []scanDir{{Token: "expired"}}, Watermark: "old"}.encode()
	provider := scanProvider{google: func(token, mark string, delta bool) (connectors.GoogleCategoryPage, error) {
		if delta {
			t.Fatal("unexpected delta")
		}
		if token == "expired" {
			return connectors.GoogleCategoryPage{}, connectors.ErrCategoryCursor
		}
		if token != "" || mark != "" {
			t.Fatal("stale cursor or watermark")
		}
		return connectors.GoogleCategoryPage{Watermark: "new"}, nil
	}}
	scan := provider.scanner(store)
	delay, err := scan.step(t.Context(), a, &categorySample{})
	if !errors.Is(err, connectors.ErrCategoryCursor) || delay <= 0 || len(store.writes) != 1 || !store.writes[0].Partial || store.writes[0].Reset {
		t.Fatal("unsafe cursor reset", err)
	}
	var cp scanCheckpoint
	if err := cp.decode(store.state.Checkpoint); err != nil {
		t.Fatal(err)
	}
	cp.After = time.Time{}
	store.state.Checkpoint = cp.encode()
	if _, err := scan.step(t.Context(), a, &categorySample{}); err != nil || len(store.writes) != 2 || !store.writes[1].Complete || store.state.Generation == old {
		t.Fatal("fresh scan failed", err)
	}
}

func TestCategoryWorkerTimeoutRotation(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		store := &scanTestStore{accounts: make([]categoryAccount, 300)}
		for i := range store.accounts {
			store.accounts[i].ID = uuid.New()
		}
		seen := make(chan uuid.UUID, 310)
		scanner := categoryScanner{store: readOnlyScanStore{store}, logger: slog.New(slog.DiscardHandler), connect: func(ctx context.Context, a accountWithProvider) (connectors.Connector, error) {
			seen <- a.ID
			<-ctx.Done()
			return nil, ctx.Err()
		}}
		start := time.Now()
		done := make(chan struct{})
		go func() { defer close(done); scanner.run(ctx, 100*time.Millisecond) }()
		ids := map[uuid.UUID]bool{}
		deadline := time.After(50 * time.Minute)
		for len(ids) < 300 {
			select {
			case id := <-seen:
				if ids[id] {
					t.Fatal("retry ahead of first turn")
				}
				ids[id] = true
			case <-deadline:
				t.Fatal("rotation exceeded 50 minutes", len(ids))
			}
		}
		cancel()
		<-done
		t.Log("300 timeout accounts dispatched in", time.Since(start))
	})
}

func TestCategoryWorkerRefreshDuringPage(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		store := &scanTestStore{accounts: make([]categoryAccount, 1)}
		store.accounts[0].ID = uuid.New()
		provider := scanProvider{list: func(_, token string) (connectors.ListPage, error) {
			if token == "" {
				// Cross the ten-second account refresh while this page is busy.
				time.Sleep(11 * time.Second)
				return connectors.ListPage{IsTruncated: true, NextContinuationToken: "second"}, nil
			}
			if token != "second" {
				t.Errorf("unexpected continuation %q", token)
			}
			time.Sleep(2 * time.Second)
			return connectors.ListPage{}, nil
		}}
		scanner := provider.scanner(store)
		scanner.logger = slog.New(slog.DiscardHandler)
		done := make(chan struct{})
		go func() { defer close(done); scanner.run(ctx, 100*time.Millisecond) }()
		time.Sleep(21 * time.Second)
		cancel()
		<-done
		if len(store.writes) != 2 || store.writes[0].Complete || !store.writes[1].Complete || store.writes[0].Generation != store.writes[1].Generation {
			t.Fatalf("expected two pages in one completed generation, got %d writes", len(store.writes))
		}
	})
}

// Simulate one control committed between consecutive scheduler refreshes.
type controlledScanStore struct{ readOnlyScanStore }

func (s controlledScanStore) Accounts(context.Context) ([]categoryAccount, error) {
	s.accounts[0].control++
	return s.accounts, nil
}

func TestCategoryControlResetsScheduler(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		store := &scanTestStore{accounts: make([]categoryAccount, 1)}
		store.accounts[0].ID = uuid.New()
		calls := make(chan struct{}, 4)
		release := make(chan struct{})
		scanner := scanProvider{list: func(string, string) (connectors.ListPage, error) {
			calls <- struct{}{}
			<-release
			return connectors.ListPage{}, nil
		}}.scanner(controlledScanStore{readOnlyScanStore{store}})
		go scanner.run(ctx, 100*time.Millisecond)
		select {
		case <-calls:
		case <-time.After(time.Second):
			t.Fatal("worker did not start")
		}
		synctest.Wait()
		time.Sleep(11 * time.Second)
		synctest.Wait()
		if len(calls) != 0 {
			t.Fatal("overlapping pages")
		}
		close(release)
		select {
		case <-calls:
		case <-time.After(time.Second):
			t.Fatal("late result overwrote new due")
		}
		synctest.Wait()
		select {
		case <-calls:
		case <-time.After(11 * time.Second):
			t.Fatal("control did not wake sleeping account")
		}
	})
}
