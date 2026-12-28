package oauth

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"cloudrive/api/internal/lib/provideroauth"
	"cloudrive/api/internal/models"

	"github.com/google/uuid"
	"golang.org/x/oauth2"
)

// stubStore implements AccountStore against in-memory maps; the write
// counters let tests tell refreshes from cache hits.
type stubStore struct {
	mu           sync.Mutex
	creds        map[uuid.UUID][]byte
	status       map[uuid.UUID]string
	vaultWrites  atomic.Int32
	statusWrites atomic.Int32
}

func (s *stubStore) Get(_ context.Context, id uuid.UUID) (models.StorageAccount, error) {
	return models.StorageAccount{ID: id, Status: "active"}, nil
}

func (s *stubStore) Credentials(_ context.Context, id uuid.UUID) ([]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	raw, ok := s.creds[id]
	if !ok {
		return nil, io.ErrUnexpectedEOF
	}
	return raw, nil
}

func (s *stubStore) UpdateCredentials(_ context.Context, id uuid.UUID, raw []byte) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.creds[id] = raw
	s.vaultWrites.Add(1)
	return nil
}

func (s *stubStore) UpdateStatus(_ context.Context, id uuid.UUID, status string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.status == nil {
		s.status = map[uuid.UUID]string{}
	}
	s.status[id] = status
	s.statusWrites.Add(1)
	return nil
}

// stubFlow implements TokenRefresher so the refresh path runs without
// provider endpoints; err drives the failure branches.
type stubFlow struct {
	refreshes atomic.Int32
	err       error
}

func (f *stubFlow) Slug() string                   { return "stub" }
func (f *stubFlow) Configured() bool               { return true }
func (f *stubFlow) AuthorizationURL(string) string { return "" }
func (f *stubFlow) Exchange(context.Context, string) (provideroauth.Credentials, provideroauth.Profile, error) {
	return provideroauth.Credentials{}, provideroauth.Profile{}, nil
}
func (f *stubFlow) Profile(context.Context, provideroauth.Credentials) (provideroauth.Profile, error) {
	return provideroauth.Profile{}, nil
}

// RefreshToken implements TokenRefresher.
func (f *stubFlow) RefreshToken(_ context.Context, creds provideroauth.Credentials) (provideroauth.Credentials, error) {
	if f.err != nil {
		return provideroauth.Credentials{}, f.err
	}
	n := f.refreshes.Add(1)
	return provideroauth.Credentials{
		AccessToken:  fmt.Sprintf("access-%d", n),
		RefreshToken: fmt.Sprintf("refresh-%d", n),
		ExpiresAt:    time.Now().Add(time.Hour).UTC().Format(time.RFC3339),
	}, nil
}

func testLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}

func vaultJSON(accessToken, refreshToken string, expiresAt time.Time) []byte {
	raw, err := json.Marshal(provideroauth.Credentials{
		AccessToken:  accessToken,
		RefreshToken: refreshToken,
		ExpiresAt:    expiresAt.UTC().Format(time.RFC3339),
	})
	if err != nil {
		panic(err)
	}
	return raw
}

func expiredVault() []byte {
	return vaultJSON("old-access", "old-refresh", time.Now().Add(-time.Hour))
}

func freshVault() []byte {
	return vaultJSON("vault-access", "vault-refresh", time.Now().Add(time.Hour))
}

func TestCategoryFreshFromVault(t *testing.T) {
	id := uuid.New()
	store := &stubStore{creds: map[uuid.UUID][]byte{id: freshVault()}}
	flow := &stubFlow{}
	m := NewManager(store, func(string) provideroauth.Flow { return flow }, testLogger())
	if _, err := m.EnsureFresh(t.Context(), id, "stub"); err != nil {
		t.Fatal(err)
	}
	store.creds[id] = vaultJSON("replacement", "replacement-grant", time.Now().Add(time.Hour))
	got, err := m.FreshFromVault(t.Context(), id, "stub")
	if err != nil || got.AccessToken != "replacement" || flow.refreshes.Load() != 0 {
		t.Fatal("failed to honor replaced grant")
	}
	cached, err := m.EnsureFresh(t.Context(), id, "stub")
	if err != nil || cached.AccessToken != "replacement" {
		t.Fatal("stale cache")
	}
}

func TestEnsureFreshRefreshesExpiredVault(t *testing.T) {
	id := uuid.Must(uuid.NewV7())
	store := &stubStore{creds: map[uuid.UUID][]byte{id: expiredVault()}}
	flow := &stubFlow{}
	m := NewManager(store, func(string) provideroauth.Flow { return flow }, testLogger())

	creds, err := m.EnsureFresh(t.Context(), id, "stub")
	if err != nil {
		t.Fatalf("EnsureFresh: %v", err)
	}
	if creds.AccessToken != "access-1" {
		t.Errorf("access token = %q, want access-1", creds.AccessToken)
	}
	if got := flow.refreshes.Load(); got != 1 {
		t.Errorf("refreshes = %d, want 1", got)
	}
	if got := store.vaultWrites.Load(); got != 1 {
		t.Errorf("vault writes = %d, want 1", got)
	}

	// A second call is a cache hit: no extra refresh, no extra vault write.
	again, err := m.EnsureFresh(t.Context(), id, "stub")
	if err != nil {
		t.Fatalf("second EnsureFresh: %v", err)
	}
	if again.AccessToken != "access-1" {
		t.Errorf("second access token = %q, want access-1", again.AccessToken)
	}
	if got := flow.refreshes.Load(); got != 1 {
		t.Errorf("refreshes after cache hit = %d, want 1", got)
	}
	if got := store.vaultWrites.Load(); got != 1 {
		t.Errorf("vault writes after cache hit = %d, want 1", got)
	}
}

func TestVaultFreshSkipsRefresh(t *testing.T) {
	id := uuid.Must(uuid.NewV7())
	store := &stubStore{creds: map[uuid.UUID][]byte{id: freshVault()}}
	flow := &stubFlow{}
	m := NewManager(store, func(string) provideroauth.Flow { return flow }, testLogger())

	creds, err := m.EnsureFresh(t.Context(), id, "stub")
	if err != nil {
		t.Fatalf("EnsureFresh: %v", err)
	}
	if creds.AccessToken != "vault-access" {
		t.Errorf("access token = %q, want vault-access", creds.AccessToken)
	}
	if got := flow.refreshes.Load(); got != 0 {
		t.Errorf("refreshes = %d, want 0", got)
	}
}

func TestRefreshNowForcesRefresh(t *testing.T) {
	id := uuid.Must(uuid.NewV7())
	store := &stubStore{creds: map[uuid.UUID][]byte{id: freshVault()}}
	flow := &stubFlow{}
	m := NewManager(store, func(string) provideroauth.Flow { return flow }, testLogger())

	creds, err := m.RefreshNow(t.Context(), id, "stub")
	if err != nil {
		t.Fatalf("RefreshNow: %v", err)
	}
	if creds.AccessToken != "access-1" {
		t.Errorf("access token = %q, want access-1", creds.AccessToken)
	}
	if got := flow.refreshes.Load(); got != 1 {
		t.Errorf("refreshes = %d, want 1", got)
	}
}

func TestPermanentFailureMarksExpired(t *testing.T) {
	id := uuid.Must(uuid.NewV7())
	store := &stubStore{creds: map[uuid.UUID][]byte{id: expiredVault()}}
	flow := &stubFlow{err: &oauth2.RetrieveError{
		Response: &http.Response{StatusCode: 400},
	}}
	m := NewManager(store, func(string) provideroauth.Flow { return flow }, testLogger())

	if _, err := m.EnsureFresh(t.Context(), id, "stub"); err == nil {
		t.Fatal("EnsureFresh with invalid_grant: want error")
	}
	if got := store.statusWrites.Load(); got != 1 {
		t.Errorf("status writes = %d, want 1 (account marked expired)", got)
	}
	if store.status[id] != "expired" {
		t.Errorf("status = %q, want expired", store.status[id])
	}
}

func TestTransientFailureKeepsStatus(t *testing.T) {
	id := uuid.Must(uuid.NewV7())
	store := &stubStore{creds: map[uuid.UUID][]byte{id: expiredVault()}}
	flow := &stubFlow{err: fmt.Errorf("connection reset by peer")}
	m := NewManager(store, func(string) provideroauth.Flow { return flow }, testLogger())

	if _, err := m.EnsureFresh(t.Context(), id, "stub"); err == nil {
		t.Fatal("EnsureFresh with transient error: want error")
	}
	if got := store.statusWrites.Load(); got != 0 {
		t.Errorf("status writes = %d, want 0 (transient failure keeps status)", got)
	}
}

func TestUnconfiguredFlowServesVault(t *testing.T) {
	id := uuid.Must(uuid.NewV7())
	store := &stubStore{creds: map[uuid.UUID][]byte{id: expiredVault()}}
	m := NewManager(store, func(string) provideroauth.Flow { return nil }, testLogger())

	creds, err := m.EnsureFresh(t.Context(), id, "stub")
	if err != nil {
		t.Fatalf("EnsureFresh without flow: %v", err)
	}
	if creds.AccessToken != "old-access" {
		t.Errorf("access token = %q, want the vault copy old-access", creds.AccessToken)
	}
}

func TestConcurrentRefreshIsSingleFlight(t *testing.T) {
	id := uuid.Must(uuid.NewV7())
	store := &stubStore{creds: map[uuid.UUID][]byte{id: expiredVault()}}
	flow := &stubFlow{}
	m := NewManager(store, func(string) provideroauth.Flow { return flow }, testLogger())

	const callers = 8
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := 0; i < callers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			if _, err := m.EnsureFresh(t.Context(), id, "stub"); err != nil {
				t.Errorf("EnsureFresh: %v", err)
			}
		}()
	}
	close(start)
	wg.Wait()

	if got := flow.refreshes.Load(); got != 1 {
		t.Errorf("refreshes = %d, want exactly 1 across %d concurrent callers", got, callers)
	}
}
