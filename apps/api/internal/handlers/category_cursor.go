package handlers

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"sync"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// Store only listing positions, never rows or connector handles. Random
// references keep paths and provider tokens out of URLs. Replaying a cursor
// clones the stack so concurrent retries do not advance one another.
type categoryPosition struct {
	account int
	pending []categoryDir
}
type categoryDir struct{ prefix, token string }
type categoryCursor struct {
	key      string
	scope    [32]byte
	expires  time.Time
	position categoryPosition
}
type categoryCursors struct {
	mu    sync.Mutex
	slots [512]categoryCursor
	next  int
}

func categoryScope(c fiber.Ctx, ws uuid.UUID, accounts []accountWithProvider, version int64) [32]byte {
	user, _ := currentUser(c) // driveWorkspace already verified membership
	h := sha256.New()
	enc := json.NewEncoder(h)
	_ = enc.Encode([]string{ws.String(), user.String(), c.Query("category"), c.Query("q"), c.Query("providers"), c.Query("accounts")})
	_ = enc.Encode(version)
	for _, a := range accounts {
		_ = enc.Encode([]string{a.ID.String(), a.Provider.Slug, a.Provider.Protocol, string(a.Settings)})
	}
	return [32]byte(h.Sum(nil))
}

func (s *categoryCursors) load(key string, scope [32]byte) (categoryPosition, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, slot := range s.slots {
		if slot.key == key && slot.scope == scope && time.Now().Before(slot.expires) {
			p := slot.position
			p.pending = append([]categoryDir(nil), p.pending...)
			return p, true
		}
	}
	return categoryPosition{}, false
}

func (s *categoryCursors) save(scope [32]byte, p categoryPosition) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	key := rand.Text()
	p.pending = append([]categoryDir(nil), p.pending...)
	s.slots[s.next] = categoryCursor{key, scope, time.Now().Add(15 * time.Minute), p}
	s.next = (s.next + 1) % len(s.slots)
	return key
}
