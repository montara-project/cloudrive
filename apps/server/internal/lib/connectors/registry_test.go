package connectors

import (
	"context"
	"encoding/json"
	"sync/atomic"
	"testing"

	"github.com/google/uuid"
)

// s3VaultJSON returns minimal s3_compatible vault credentials; connector
// construction never dials the endpoint, so the values are inert.
func s3VaultJSON() []byte {
	raw, err := json.Marshal(map[string]any{
		"endpoint":          "http://127.0.0.1:9000",
		"access_key_id":     "test",
		"secret_access_key": "secret",
		"bucket":            "test",
		"secure":            false,
	})
	if err != nil {
		panic(err)
	}
	return raw
}

func TestForCachesUntilVersionBump(t *testing.T) {
	var loads atomic.Int32
	var version atomic.Int64

	r := &Registry{
		Credentials: func(_ context.Context, _ uuid.UUID) ([]byte, error) {
			loads.Add(1)
			return s3VaultJSON(), nil
		},
		Version: func() int64 { return version.Load() },
	}
	account := AccountInput{ID: uuid.Must(uuid.NewV7()), Settings: json.RawMessage("{}")}

	first, err := r.For(t.Context(), account, "s3_compatible", "s3_compatible")
	if err != nil {
		t.Fatalf("For: %v", err)
	}

	second, err := r.For(t.Context(), account, "s3_compatible", "s3_compatible")
	if err != nil {
		t.Fatalf("second For: %v", err)
	}
	if first != second {
		t.Error("second For returned a different connector: cache miss on unchanged version")
	}
	if got := loads.Load(); got != 1 {
		t.Errorf("vault loads = %d, want 1", got)
	}

	// A version bump rebuilds lazily: the next lookup constructs a fresh
	// connector and replaces the stale entry.
	version.Store(7)
	third, err := r.For(t.Context(), account, "s3_compatible", "s3_compatible")
	if err != nil {
		t.Fatalf("For after bump: %v", err)
	}
	if first == third {
		t.Error("For after version bump returned the stale connector")
	}
	if got := loads.Load(); got != 2 {
		t.Errorf("vault loads after bump = %d, want 2", got)
	}

	// The rebuilt entry replaced (not grew) the cache slot.
	r.mu.Lock()
	slots := len(r.cache)
	r.mu.Unlock()
	if slots != 1 {
		t.Errorf("cache slots = %d, want 1", slots)
	}
}

func TestForRequiresCredentialsLoader(t *testing.T) {
	r := &Registry{Version: func() int64 { return 0 }}
	account := AccountInput{ID: uuid.Must(uuid.NewV7())}
	if _, err := r.For(t.Context(), account, "s3_compatible", "s3_compatible"); err == nil {
		t.Error("For without a credentials loader: want error")
	}
}
