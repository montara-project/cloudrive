package middlewares

import (
	"fmt"
	"time"

	"cloudrive/server/internal/lib"
	"cloudrive/server/internal/lib/apperr"

	"github.com/gofiber/fiber/v3"
	"github.com/gofiber/fiber/v3/middleware/idempotency"
	"github.com/google/uuid"
)

// Header names and the retry window.
const (
	// HeaderIdempotencyKey carries the client-generated key on a write.
	HeaderIdempotencyKey = "X-Idempotency-Key"
	// headerIdempotencyKeyDraft is the name the IETF draft standardises.
	headerIdempotencyKeyDraft = "Idempotency-Key"
	// HeaderIdempotentReplayed marks a response served from the cache.
	HeaderIdempotentReplayed = "Idempotent-Replayed"
	// idempotencyLifetime must outlast the client's retry budget; memory
	// grows with the traffic inside it.
	idempotencyLifetime = 30 * time.Minute
)

// idempotencyNamespace is the fixed UUIDv5 namespace for derived keys;
// changing it invalidates every in-flight key.
var idempotencyNamespace = uuid.MustParse("a814bdb8-df9a-4f80-80c5-cf636f828a6f")

// Idempotency guards writes against duplicate work; the guard is built once
// in New and the method value is mounted per mutating route after
// Authorization.
func (m *Middlewares) Idempotency(c fiber.Ctx) error {
	return m.idempotency(c)
}

// newIdempotencyGuard builds the scoped replay cache once per process: a
// repeated key returns the original response. The Fiber middleware keys on
// the raw header, so this wrapper scopes the key to caller + route first
// (see scopedIdempotencyKey). The response cache is per-process; move it to
// shared storage when more than one instance runs.
func newIdempotencyGuard() fiber.Handler {
	guard := idempotency.New(idempotency.Config{
		KeyHeader: HeaderIdempotencyKey,
		// Keep only the content type: fasthttp recomputes Content-Length and
		// Date on replay; a stored copy would be stale.
		KeepResponseHeaders: []string{fiber.HeaderContentType},
		Lifetime:            idempotencyLifetime,
	})

	return func(c fiber.Ctx) error {
		// Accept both the IETF-draft name (Idempotency-Key) and Fiber's
		// default (X-Idempotency-Key) so draft-following clients are not
		// duplicated.
		header := HeaderIdempotencyKey
		raw := c.Get(header)
		if raw == "" {
			header = headerIdempotencyKeyDraft
			raw = c.Get(header)
		}
		if raw == "" {
			return c.Next()
		}

		// Normalise before deriving so "{uuid}" and bare uuid share an
		// entry; the derived UUID satisfies the middleware's 36-char check.
		clientKey, err := uuid.Parse(raw)
		if err != nil {
			return apperr.New(apperr.KindBadRequest, "%s must be a UUID", header)
		}

		uid, err := lib.ContextGetUID(c)
		if err != nil {
			return apperr.ErrUnauthorized
		}

		// The middleware reads this header itself; rewriting it carries
		// the scope.
		c.Request().Header.Set(HeaderIdempotencyKey, scopedIdempotencyKey(uid, c.Method(), c.Path(), clientKey))

		if err := guard(c); err != nil {
			return err
		}

		// Only replayed responses are marked; the stored copy was written
		// before this runs, so the marker never enters the cache.
		if idempotency.IsFromCache(c) {
			c.Set(HeaderIdempotentReplayed, "true")
		}
		return nil
	}
}

// scopedIdempotencyKey derives the storage key from caller + route + client
// key, so a key reused by another user or route cannot replay this response.
func scopedIdempotencyKey(uid uuid.UUID, method, path string, clientKey uuid.UUID) string {
	scope := fmt.Appendf(nil, "%s\x00%s\x00%s\x00%s", uid, method, path, clientKey)
	return uuid.NewSHA1(idempotencyNamespace, scope).String()
}
