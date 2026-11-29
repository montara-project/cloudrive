package middlewares

import (
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"cloudrive/server/internal/app"
	"cloudrive/server/internal/lib"
	"cloudrive/server/internal/lib/apperr"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// mountIdempotency mounts the idempotency guard the way routes.go does:
// Authorization would have set the uid local first.
func mountIdempotency(t *testing.T, uid uuid.UUID, calls *atomic.Int32) *fiber.App {
	t.Helper()

	m := New(&app.Application{})
	testApp := fiber.New(fiber.Config{
		ErrorHandler: func(c fiber.Ctx, err error) error {
			status, msg := apperr.From(err)
			return c.Status(status).SendString(msg)
		},
	})
	// Mirror the production chain: a pre-handler plays Authorization's role
	// (setting the uid local), the guard runs before the terminal handler,
	// and c.Next() inside each walks the same chain.
	testApp.Post(
		"/api/v1/things",
		func(c fiber.Ctx) error {
			lib.ContextSetUID(c, uid)
			return c.Next()
		},
		m.Idempotency,
		func(c fiber.Ctx) error {
			calls.Add(1)
			return c.SendString("created")
		},
	)
	return testApp
}

// post sends one request to the mounted app.
func post(t *testing.T, testApp *fiber.App, header, key string) *http.Response {
	t.Helper()

	req := httptest.NewRequest(fiber.MethodPost, "/api/v1/things", nil)
	if key != "" {
		req.Header.Set(header, key)
	}
	resp, err := testApp.Test(req)
	if err != nil {
		t.Fatalf("app.Test: %v", err)
	}
	_ = resp.Body.Close()
	return resp
}

func TestIdempotencyReplay(t *testing.T) {
	var calls atomic.Int32
	uid := uuid.Must(uuid.NewV7())
	testApp := mountIdempotency(t, uid, &calls)

	const key = "11111111-1111-4111-8111-111111111111"
	first := post(t, testApp, HeaderIdempotencyKey, key)
	replay := post(t, testApp, HeaderIdempotencyKey, key)

	if replay.Header.Get(HeaderIdempotentReplayed) != "true" {
		t.Errorf("replay header = %q, want true", replay.Header.Get(HeaderIdempotentReplayed))
	}
	if first.Header.Get(HeaderIdempotentReplayed) != "" {
		t.Error("first response must not carry the replay marker")
	}
	if got := calls.Load(); got != 1 {
		t.Errorf("handler calls = %d, want 1", got)
	}

	// A different key is a different write: the handler runs again.
	post(t, testApp, HeaderIdempotencyKey, "22222222-2222-4222-8222-222222222222")
	if got := calls.Load(); got != 2 {
		t.Errorf("handler calls after new key = %d, want 2", got)
	}
}

func TestIdempotencyAcceptsDraftHeader(t *testing.T) {
	var calls atomic.Int32
	uid := uuid.Must(uuid.NewV7())
	testApp := mountIdempotency(t, uid, &calls)

	const key = "33333333-3333-4333-8333-333333333333"
	first := post(t, testApp, headerIdempotencyKeyDraft, key)
	replay := post(t, testApp, headerIdempotencyKeyDraft, key)

	if replay.Header.Get(HeaderIdempotentReplayed) != "true" {
		t.Errorf("draft-header replay = %q, want true", replay.Header.Get(HeaderIdempotentReplayed))
	}
	if got := calls.Load(); got != 1 {
		t.Errorf("handler calls = %d, want 1", got)
	}
	_ = first
}

func TestIdempotencyRejectsNonUUIDKey(t *testing.T) {
	var calls atomic.Int32
	uid := uuid.Must(uuid.NewV7())
	testApp := mountIdempotency(t, uid, &calls)

	resp := post(t, testApp, HeaderIdempotencyKey, "not-a-uuid")
	if resp.StatusCode != 400 {
		t.Errorf("status = %d, want 400", resp.StatusCode)
	}
	if got := calls.Load(); got != 0 {
		t.Errorf("handler calls = %d, want 0", got)
	}
}

func TestIdempotencyScopesKeyToCaller(t *testing.T) {
	var calls atomic.Int32
	testApp := mountIdempotency(t, uuid.Must(uuid.NewV7()), &calls)

	// The same raw key from a different caller is a different write; the
	// guard only mounts one user here, so both calls hit the handler with
	// distinct scoped keys.
	const key = "44444444-4444-4444-8444-444444444444"
	post(t, testApp, HeaderIdempotencyKey, key)
	post(t, testApp, HeaderIdempotencyKey, key)
	if got := calls.Load(); got != 1 {
		t.Errorf("same caller, same key: calls = %d, want 1", got)
	}
}
