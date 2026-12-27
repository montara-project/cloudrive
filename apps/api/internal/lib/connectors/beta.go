package connectors

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
)

type loginState struct{ until atomic.Int64 }

func (s *loginState) needsAttention() bool { return s.until.Load() != 0 }
func (s *loginState) blocked() bool        { return time.Now().UnixNano() < s.until.Load() }
func (s *loginState) failed()              { s.until.Store(time.Now().Add(time.Minute).UnixNano()) }

func identity(protocol string, account AccountInput, creds Credentials) [32]byte {
	var settings map[string]any
	if len(account.Settings) > 0 && json.Unmarshal(account.Settings, &settings) != nil {
		return sha256.Sum256(account.Settings)
	}
	data, _ := json.Marshal([]any{protocol, settings["root_prefix"], creds})
	return sha256.Sum256(data)
}

func retire(c Connector) {
	if m, ok := c.(*megaConnector); ok {
		m.closed.Store(true)
	}
}
func (r *Registry) Forget(id uuid.UUID) {
	r.mu.Lock()
	defer r.mu.Unlock()
	retire(r.cache[id].conn)
	delete(r.cache, id)
}

func (r *Registry) NeedsAttention(id uuid.UUID) bool {
	r.mu.RLock()
	defer r.mu.RUnlock()
	s, ok := r.cache[id].conn.(interface{ needsAttention() bool })
	return ok && s.needsAttention()
}

func betaConnector(protocol string, a AccountInput, creds Credentials) (Connector, error) {
	switch protocol {
	case "mega":
		closed := new(atomic.Bool)
		m, err := newMegaConnector(a, creds, func() bool { return !closed.Load() })
		if err != nil {
			return nil, err
		}
		m.closed = closed
		return m, nil
	case "pcloud":
		return newPCloudConnector(a, creds)
	}
	return nil, ErrNotSupported
}

// Check before persisting credentials. Reserve an identity across concurrent
// submissions. A successful probe is reused once the vault transaction commits.
func (r *Registry) Probe(ctx context.Context, a AccountInput, protocol string, raw []byte) (func(bool), error) {
	creds, err := parseCredentials(a.ID.String(), string(raw))
	if err != nil {
		return nil, ErrDenied
	}
	c, err := betaConnector(protocol, a, creds)
	if err != nil {
		return nil, err
	}
	key := identity(protocol, a, creds)
	email := creds.string("email")
	if pc, ok := c.(*pcloudConnector); ok {
		email = pc.email
	}
	loginKey := identity(protocol, AccountInput{}, Credentials{"email": email, "auth": creds.string("auth")})
	r.mu.Lock()
	if r.attempts == nil {
		r.attempts = make(map[[32]byte]time.Time)
	}
	now := time.Now()
	for k, until := range r.attempts {
		if !now.Before(until) {
			delete(r.attempts, k)
		}
	}
	if _, busy := r.attempts[loginKey]; busy || len(r.attempts) >= 1024 {
		r.mu.Unlock()
		if protocol == "pcloud" {
			return nil, errPCBackoff
		}
		return nil, ErrDenied
	}
	r.attempts[loginKey] = now.Add(time.Minute)
	r.mu.Unlock()
	if err := probeQuota(ctx, c); err != nil {
		retire(c)
		return nil, err
	}
	return func(commit bool) {
		r.mu.Lock()
		defer r.mu.Unlock()
		delete(r.attempts, loginKey)
		if !commit {
			retire(c)
			return
		}
		if r.cache == nil {
			r.cache = map[uuid.UUID]entry{}
		}
		retire(r.cache[a.ID].conn)
		// Force the first lookup to compare against the committed vault row.
		r.cache[a.ID] = entry{version: -1, conn: c, identity: key}
	}, nil
}

func ValidRootSetting(protocol string, raw []byte) bool {
	if protocol != "mega" && protocol != "pcloud" {
		return true
	}
	var s struct {
		Root string `json:"root_prefix"`
	}
	if json.Unmarshal(raw, &s) != nil {
		return false
	}
	return s.Root == "" || protocol == "mega" && megaPath(s.Root) || protocol == "pcloud" && pcPath(s.Root)
}

func probeQuota(ctx context.Context, c Connector) error {
	_, _, err := c.(interface {
		Quota(context.Context) (int64, int64, error)
	}).Quota(ctx)
	if pc, ok := c.(*pcloudConnector); ok {
		if err == nil && pc.root != "" {
			_, err = pc.folder(ctx, "")
		}
		return err
	}
	if err != nil {
		return errors.New("provider authentication or quota check failed")
	}
	return nil
}
