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
	account     int
	pending     []categoryDir
	lastAccount uuid.UUID
	lastKey     string
}
type categoryDir struct{ prefix, token string }
type categoryOwner struct{ user, workspace uuid.UUID }
type categoryCursor struct {
	owner    categoryOwner
	key      string
	scope    [32]byte
	expires  time.Time
	position categoryPosition
}
type categoryCursors struct {
	mu     sync.Mutex
	slots  [512]categoryCursor
	active map[categoryOwner]int
}

func categoryScope(c fiber.Ctx, ws uuid.UUID, accounts []accountWithProvider, version int64, epochs ...uuid.UUID) [32]byte {
	user, _ := currentUser(c) // driveWorkspace already verified membership
	h := sha256.New()
	enc := json.NewEncoder(h)
	_ = enc.Encode([]string{ws.String(), user.String(), c.Query("category"), c.Query("q"), c.Query("providers"), c.Query("accounts"), c.Query("source"), c.Query("drive_id"), c.Query("pool_id")})
	_ = enc.Encode(version)
	_ = enc.Encode(epochs)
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

func (s *categoryCursors) save(owner categoryOwner, scope [32]byte, p categoryPosition) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	key := rand.Text()
	p.pending = append([]categoryDir(nil), p.pending...)
	// Prefer unused slots. Under pressure reclaim the oldest position
	// from the largest consumer so one busy reader cannot flush the ring.
	now := time.Now()
	counts := make(map[categoryOwner]int)
	index := -1
	for i, slot := range s.slots {
		if !now.Before(slot.expires) {
			index = i
			break
		}
		counts[slot.owner]++
	}
	if index < 0 {
		counts[owner]++
		for i, slot := range s.slots {
			if index < 0 {
				index = i
				continue
			}
			best := s.slots[index]
			if counts[slot.owner] > counts[best.owner] || (counts[slot.owner] == counts[best.owner] && slot.expires.Before(best.expires)) {
				index = i
			}
		}
	}
	s.slots[index] = categoryCursor{owner, key, scope, now.Add(15 * time.Minute), p}
	return key
}

// Keep a single user's stalled calls from taking every provider slot.
func (s *categoryCursors) reserve(owner categoryOwner) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.active == nil {
		s.active = make(map[categoryOwner]int)
	}
	if s.active[owner] >= 2 {
		return false
	}
	s.active[owner]++
	return true
}
func (s *categoryCursors) release(owner categoryOwner) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.active[owner]--
	if s.active[owner] == 0 {
		delete(s.active, owner)
	}
}
