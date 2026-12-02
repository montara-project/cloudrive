package middlewares

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v3"
)

func TestTurnstileMiddleware(t *testing.T) {
	orig := turnstileVerifier
	t.Cleanup(func() { turnstileVerifier = orig })

	newApp := func(on bool, secret string, allowed []string) *fiber.App {
		app := fiber.New(fiber.Config{ErrorHandler: ErrorHandler(nil)})
		app.Use(Turnstile(on, secret, allowed))
		app.Post("/v1/auth/magic-link/sign-in", func(c fiber.Ctx) error { return c.SendStatus(http.StatusOK) })
		app.Post("/v1/auth/email-password/sign-in", func(c fiber.Ctx) error { return c.SendStatus(http.StatusOK) })
		app.Get("/v1/auth/me", func(c fiber.Ctx) error { return c.SendStatus(http.StatusOK) })
		return app
	}

	t.Run("disabled or empty secret passes through", func(t *testing.T) {
		for _, tc := range []struct {
			on     bool
			secret string
		}{
			{false, "sec"},
			{true, ""},
		} {
			app := newApp(tc.on, tc.secret, nil)
			req := httptest.NewRequest(http.MethodPost, "/v1/auth/email-password/sign-in", nil)
			res, err := app.Test(req)
			if err != nil {
				t.Fatal(err)
			}
			if res.StatusCode != http.StatusOK {
				t.Fatalf("status = %d, want 200", res.StatusCode)
			}
		}
	})

	t.Run("non-gated endpoint passes through", func(t *testing.T) {
		app := newApp(true, "sec", []string{"app.example.com"})
		req := httptest.NewRequest(http.MethodGet, "/v1/auth/me", nil)
		res, err := app.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		if res.StatusCode != http.StatusOK {
			t.Fatalf("status = %d, want 200", res.StatusCode)
		}
	})

	t.Run("missing or oversized token returns 403", func(t *testing.T) {
		app := newApp(true, "sec", []string{"app.example.com"})

		for _, tok := range []string{"", strings.Repeat("x", 2049)} {
			req := httptest.NewRequest(http.MethodPost, "/v1/auth/email-password/sign-in", nil)
			if tok != "" {
				req.Header.Set(HeaderTurnstileResponse, tok)
			}
			res, err := app.Test(req)
			if err != nil {
				t.Fatal(err)
			}
			if res.StatusCode != http.StatusForbidden {
				t.Fatalf("token len %d: status = %d, want 403", len(tok), res.StatusCode)
			}
		}
	})

	t.Run("validates success, action, and allowed hostname", func(t *testing.T) {
		app := newApp(true, "sec", []string{"app.example.com"})

		cases := []struct {
			name   string
			result siteverifyResult
			err    error
			want   int
		}{
			{"ok", siteverifyResult{Success: true, Action: "magic_link", Hostname: "app.example.com"}, nil, http.StatusOK},
			{"wrong action", siteverifyResult{Success: true, Action: "sign_in", Hostname: "app.example.com"}, nil, http.StatusForbidden},
			{"wrong hostname", siteverifyResult{Success: true, Action: "magic_link", Hostname: "evil.example.com"}, nil, http.StatusForbidden},
			{"failed verify", siteverifyResult{Success: false, Action: "magic_link", Hostname: "app.example.com"}, nil, http.StatusForbidden},
			{"upstream error", siteverifyResult{}, errors.New("timeout"), http.StatusServiceUnavailable},
		}

		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				turnstileVerifier = func(_ context.Context, _, _, _ string) (siteverifyResult, error) {
					return tc.result, tc.err
				}
				req := httptest.NewRequest(http.MethodPost, "/v1/auth/magic-link/sign-in", nil)
				req.Header.Set(HeaderTurnstileResponse, "valid-token")
				res, err := app.Test(req)
				if err != nil {
					t.Fatal(err)
				}
				if res.StatusCode != tc.want {
					t.Fatalf("status = %d, want %d", res.StatusCode, tc.want)
				}
			})
		}
	})
}
