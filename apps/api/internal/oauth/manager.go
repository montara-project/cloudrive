// Package oauth refreshes expiring OAuth credentials of connected storage
// accounts just-in-time: connector construction and the manual refresh
// endpoint consult it, and a refresh persists the rotated tokens back into
// the account's vault row, so a single-use refresh token is only ever sent
// once (providers answer a consumed token with invalid_grant, permanently
// disabling the account).
package oauth

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"cloudrive/api/internal/lib/provideroauth"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"

	"github.com/google/uuid"
	"golang.org/x/oauth2"
)

// refreshSkew refreshes a token this early so in-flight requests never race
// a just-expired token.
const refreshSkew = 60 * time.Second

// tokenOpTimeout bounds each vault read, provider refresh call, and vault
// write inside Token(): the oauth2.TokenSource.Token() contract carries no
// context, so the manager supplies its own bounded one.
const tokenOpTimeout = 30 * time.Second

// AccountStore is the repository surface the manager needs: vault reads
// return decrypted credentials JSON, writes re-seal new tokens.
type AccountStore interface {
	Get(ctx context.Context, id uuid.UUID) (models.StorageAccount, error)
	Credentials(ctx context.Context, id uuid.UUID) ([]byte, error)
	UpdateCredentials(ctx context.Context, id uuid.UUID, credentials []byte) error
	UpdateStatus(ctx context.Context, id uuid.UUID, status string) error
}

// FlowFor resolves the OAuth flow of one provider slug.
type FlowFor func(slug string) provideroauth.Flow

// Manager refreshes expiring OAuth credentials just-in-time, persisting the
// rotated tokens back into the account's vault row.
type Manager struct {
	store   AccountStore
	flowFor FlowFor
	log     *slog.Logger

	// refreshMu/refreshing serialise refresh per account: refresh tokens are
	// single-use, so a concurrent caller waits, re-reads the vault, and reuses
	// the rotated token rather than re-sending the consumed one.
	refreshMu  sync.Mutex
	refreshing map[uuid.UUID]*sync.Mutex

	// mu/tokens cache the freshest credential set per account; entries carry
	// the parsed expiry, so a valid token is served without vault reads.
	mu     sync.RWMutex
	tokens map[uuid.UUID]tokenEntry
}

// tokenEntry is one cached credential set with its parsed expiry.
type tokenEntry struct {
	creds provideroauth.Credentials
	exp   time.Time
}

// NewManager builds the manager over the account store, the provider-flow
// resolver, and an optional logger.
func NewManager(store AccountStore, flowFor FlowFor, log *slog.Logger) *Manager {
	return &Manager{
		store:      store,
		flowFor:    flowFor,
		log:        log,
		refreshing: map[uuid.UUID]*sync.Mutex{},
		tokens:     map[uuid.UUID]tokenEntry{},
	}
}

// TokenSource returns a token source that keeps the account's access token
// valid: a fresh cached token is served without vault reads, an expired one
// is refreshed under the account's singleflight and persisted. base seeds
// the first evaluation from connector construction; the vault always wins
// once the manager holds a cache entry.
func (m *Manager) TokenSource(accountID uuid.UUID, slug string, base provideroauth.Credentials) oauth2.TokenSource {
	if m == nil {
		return oauth2.StaticTokenSource(base.ToOAuth2Token())
	}
	return &managedSource{m: m, accountID: accountID, slug: slug}
}

// managedSource adapts the manager to the oauth2.TokenSource connectors
// already use; it holds no token state of its own — the manager's
// per-account cache is the single source of truth.
type managedSource struct {
	m         *Manager
	accountID uuid.UUID
	slug      string
}

// Token satisfies oauth2.TokenSource. The manager supplies the context: the
// interface contract carries none.
func (s *managedSource) Token() (*oauth2.Token, error) {
	ctx, cancel := context.WithTimeout(context.Background(), tokenOpTimeout)
	defer cancel()
	creds, err := s.m.credentials(ctx, s.accountID, s.slug)
	if err != nil {
		return nil, err
	}
	return creds.ToOAuth2Token(), nil
}

// EnsureFresh returns the account's freshest credentials, refreshing
// just-in-time when expired or about to expire.
func (m *Manager) EnsureFresh(ctx context.Context, accountID uuid.UUID, slug string) (provideroauth.Credentials, error) {
	if m == nil {
		return provideroauth.Credentials{}, errors.New("oauth manager is not configured")
	}
	return m.credentials(ctx, accountID, slug)
}

// FreshFromVault bypasses process-local tokens when a background page
// must use the current account grant, including changes on other replicas.
// Keep refresh under the normal account lock and reuse valid vault tokens.
func (m *Manager) FreshFromVault(ctx context.Context, accountID uuid.UUID, slug string) (provideroauth.Credentials, error) {
	unlock := m.lockAccount(accountID)
	defer unlock()
	return m.refreshLocked(ctx, accountID, slug, false)
}

// RefreshNow forces a refresh even when the cached or vault token is still
// valid: the manual refresh endpoint uses it under the same per-account
// lock, so it cannot race an automatic refresh into re-sending a consumed
// refresh token.
func (m *Manager) RefreshNow(ctx context.Context, accountID uuid.UUID, slug string) (provideroauth.Credentials, error) {
	unlock := m.lockAccount(accountID)
	defer unlock()

	// Manual refresh is explicit maintenance: drop any cached entry so the
	// refresh actually happens and no cached copy of the old token survives.
	m.forget(accountID)
	return m.refreshLocked(ctx, accountID, slug, true)
}

// credentials returns the freshest credentials for the account: manager
// cache, vault, or a just-in-time refresh. It is the single refresh path —
// the per-account lock serialises concurrent callers, so a single-use
// refresh token is consumed exactly once.
func (m *Manager) credentials(ctx context.Context, accountID uuid.UUID, slug string) (provideroauth.Credentials, error) {
	if e, ok := m.lookup(accountID); ok {
		return e.creds, nil
	}

	unlock := m.lockAccount(accountID)
	defer unlock()

	// Re-check after the wait: another caller may have refreshed while we
	// waited on the lock.
	if e, ok := m.lookup(accountID); ok {
		return e.creds, nil
	}

	return m.refreshLocked(ctx, accountID, slug, false)
}

// refreshLocked re-reads the vault under the account lock — another replica
// does not share this process's locks, so its rotation only becomes visible
// through this re-read. force skips the freshness shortcut so manual
// refreshes renew a still-valid token.
func (m *Manager) refreshLocked(ctx context.Context, accountID uuid.UUID, slug string, force bool) (provideroauth.Credentials, error) {
	raw, err := m.store.Credentials(ctx, accountID)
	if err != nil {
		return provideroauth.Credentials{}, fmt.Errorf("oauth: read vault credentials for account %s: %w", accountID, err)
	}

	var creds provideroauth.Credentials
	if err := json.Unmarshal(raw, &creds); err != nil {
		return provideroauth.Credentials{}, fmt.Errorf("oauth: parse vault credentials for account %s: %w", accountID, err)
	}

	entry := tokenEntry{creds: creds, exp: parseExpiry(creds)}
	if !force && entryFresh(entry) {
		m.remember(accountID, entry)
		return creds, nil
	}

	// No configured flow = no way to refresh: serve the vault copy as-is and
	// let the caller try the possibly stale token.
	flow := m.flowFor(slug)
	if flow == nil || !flow.Configured() {
		return creds, nil
	}

	renewed, err := provideroauth.Refresh(ctx, flow, creds)
	if err != nil {
		if provideroauth.IsPermanentRefresh(err) {
			if sErr := m.store.UpdateStatus(ctx, accountID, "expired"); sErr != nil {
				return provideroauth.Credentials{}, fmt.Errorf("oauth: mark account %s expired: %w (original: %w)", accountID, sErr, err)
			}
			if m.log != nil {
				m.log.Warn("oauth refresh permanently failed; account marked expired", "account", accountID, "error", err)
			}
		}
		return provideroauth.Credentials{}, fmt.Errorf("oauth: refresh failed for account %s: %w", accountID, err)
	}

	persisted, err := json.Marshal(renewed)
	if err != nil {
		return provideroauth.Credentials{}, fmt.Errorf("oauth: marshal refreshed credentials for account %s: %w", accountID, err)
	}
	if err := m.store.UpdateCredentials(ctx, accountID, persisted); err != nil {
		return provideroauth.Credentials{}, fmt.Errorf("oauth: persist refreshed credentials for account %s: %w", accountID, err)
	}

	entry = tokenEntry{creds: renewed, exp: parseExpiry(renewed)}
	m.remember(accountID, entry)
	return renewed, nil
}

// lockAccount returns a release function for the account-scoped mutex;
// mutexes live for the process lifetime, and the map is touched only under
// refreshMu.
func (m *Manager) lockAccount(id uuid.UUID) func() {
	m.refreshMu.Lock()
	mu := m.refreshing[id]
	if mu == nil {
		mu = &sync.Mutex{}
		m.refreshing[id] = mu
	}
	m.refreshMu.Unlock()

	mu.Lock()
	return mu.Unlock
}

// lookup returns the cached entry when it is still fresh.
func (m *Manager) lookup(id uuid.UUID) (tokenEntry, bool) {
	m.mu.RLock()
	e, ok := m.tokens[id]
	m.mu.RUnlock()
	if !ok || !entryFresh(e) {
		return tokenEntry{}, false
	}
	return e, true
}

// remember stores one credential set for the account.
func (m *Manager) remember(id uuid.UUID, e tokenEntry) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.tokens[id] = e
}

// forget drops the cached entry so the next call re-reads the vault.
func (m *Manager) forget(id uuid.UUID) {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.tokens, id)
}

// entryFresh reports whether an entry still has more than refreshSkew of
// validity left.
func entryFresh(e tokenEntry) bool {
	return !e.exp.IsZero() && time.Until(e.exp) > refreshSkew
}

// parseExpiry parses the RFC3339 expiry carried in vault credentials; empty
// or malformed values yield the zero time (always stale).
func parseExpiry(creds provideroauth.Credentials) time.Time {
	if creds.ExpiresAt == "" {
		return time.Time{}
	}
	exp, err := time.Parse(time.RFC3339, creds.ExpiresAt)
	if err != nil {
		return time.Time{}
	}
	return exp
}

// The concrete repository satisfies the manager's store interface.
var _ AccountStore = (*repositories.StorageAccountRepository)(nil)
