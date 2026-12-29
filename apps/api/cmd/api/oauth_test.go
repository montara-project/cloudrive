package main

import (
	"context"
	"crypto/sha256"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"cloudrive/api/internal/config"

	"github.com/Authula/authula/core/security"
	authulamodels "github.com/Authula/authula/models"
	"github.com/gofiber/fiber/v3"
)

func TestAuthulaSecretKeepsExistingKey(t *testing.T) {
	// `openssl rand -base64 48` output, a plain phrase and a 32-byte key are
	// all secrets existing deployments may run with.
	for _, secret := range []string{strings.Repeat("abcd", 16), "a plain phrase", "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="} {
		key, err := security.DecodeSecret(authulaSecret(secret))
		if err != nil {
			t.Fatalf("Authula rejects the derived secret: %v", err)
		}
		if want := sha256.Sum256([]byte(secret)); !slices.Equal(key, want[:]) {
			t.Fatal("derived key differs from the one older versions encrypted with")
		}
	}
}

func TestOAuthProviders(t *testing.T) {
	enabled := func(cfg config.Config) string {
		var names []string
		for name, p := range oauthProviders(cfg) {
			if p.IsEnabled() {
				names = append(names, name)
			}
		}
		slices.Sort(names)
		return strings.Join(names, ",")
	}

	var cfg config.Config
	cfg.Auth.BaseURL = "https://api.example.com"
	cfg.Dropbox = config.ConfigDropbox{ClientID: "id", ClientSecret: "secret"}
	if got := enabled(cfg); got != "" {
		t.Fatalf("storage credentials enabled a sign-in: %s", got)
	}

	cfg.Google = config.ConfigGoogle{ClientID: "id", ClientSecret: "secret"}
	cfg.GitHub = config.ConfigGitHub{ClientID: "id", ClientSecret: "secret"}
	cfg.Microsoft = config.ConfigMicrosoft{ClientID: "id", ClientSecret: "secret"}
	if got := enabled(cfg); got != "github,google" {
		t.Fatalf("without mail enabled = %s, want github,google", got)
	}

	cfg.Resend = config.ConfigResend{ApiKey: "re_key", FromEmail: "app@example.com"}
	if got := enabled(cfg); got != "github,google,microsoft" {
		t.Fatalf("enabled = %s, want github,google,microsoft", got)
	}
	if got := oauthProviders(cfg)["microsoft"].RedirectURL; got != "https://api.example.com/v1/auth/oauth2/callback/microsoft" {
		t.Fatalf("microsoft callback = %s", got)
	}

	cfg.Auth.BaseURL = "http://192.168.1.10:8080"
	if got := enabled(cfg); got != "" {
		t.Fatalf("plain http callback enabled %s; Authula would refuse to boot", got)
	}
}

func TestVerifiedEmailGate(t *testing.T) {
	type gateCase struct {
		provider                        string
		verified, claimed, canMail, bad bool
		want                            string // error code, "" when signed in
	}
	for _, tc := range []gateCase{
		{provider: "microsoft", canMail: true, want: "verify-email"},
		{provider: "github", canMail: true, want: "verify-email"},
		{provider: "microsoft", want: "no-access"},
		{provider: "microsoft", verified: true},
		{provider: "github", claimed: true, canMail: true},
		{provider: "google", claimed: true},
		{provider: "google"},
		{provider: "google", bad: true, want: "no-access"},
	} {
		req := httptest.NewRequest(http.MethodGet, "/v1/auth/oauth2/callback/"+tc.provider, nil)
		w := httptest.NewRecorder()
		rc := &authulamodels.RequestContext{
			Request:        req,
			ResponseWriter: w,
			Path:           req.URL.Path,
			RedirectURL:    "https://app.example.com/auth/callback",
			Actor:          &authulamodels.Actor{ID: "u1", Type: authulamodels.ActorUser},
			Values: map[string]any{
				authulamodels.ContextAuthSuccess.String():  true,
				authulamodels.ContextSessionToken.String(): "tok",
			},
		}
		sent := 0
		gate := verifiedEmailGate{
			user: func(context.Context, string) (*authulamodels.User, error) {
				return &authulamodels.User{ID: "u1", EmailVerified: tc.verified}, nil
			},
			claim: func(context.Context, string, string, string) (bool, error) {
				if tc.bad {
					return false, errors.New("db down")
				}
				return tc.claimed, nil
			},
			rememberBrowser: unverifiedUsers{secret: "s"}.rememberBrowser,
		}
		if tc.canMail {
			gate.sendVerification = func(context.Context, string) error { sent++; return nil }
		}
		if !isOAuthSignIn(rc) {
			t.Fatalf("%+v: gate did not match", tc)
		}
		if err := gate.hook(rc); (err != nil) != tc.bad {
			t.Fatalf("%+v: err = %v", tc, err)
		}

		_, hasSession := rc.Values[authulamodels.ContextSessionToken.String()]
		wantURL := "https://app.example.com/auth/callback"
		if tc.want != "" {
			wantURL += "?error=" + tc.want
		}
		if rc.RedirectURL != wantURL || hasSession != (tc.want == "") || rc.Handled != (tc.want != "") {
			t.Errorf("%+v: redirect=%s session=%v handled=%v", tc, rc.RedirectURL, hasSession, rc.Handled)
		}
		if asked := tc.want == "verify-email"; (sent == 1) != asked || (w.Header().Get("Set-Cookie") != "") != asked {
			t.Errorf("%+v: mails=%d cookie=%q", tc, sent, w.Header().Get("Set-Cookie"))
		}
	}
}

func TestRedirectFailedCallback(t *testing.T) {
	app := fiber.New()
	app.Use(authBasePath, redirectFailedCallback("https://app.example.com"), func(c fiber.Ctx) error {
		status := fiber.Query[int](c, "status")
		return c.Status(status).JSON(fiber.Map{"message": "x"})
	})

	for path, want := range map[string]string{
		"/oauth2/callback/github?status=422":    "https://app.example.com/auth/callback?error=rejected",
		"/oauth2/callback/microsoft?status=409": "https://app.example.com/auth/callback?error=rejected",
		"/oauth2/callback/google?status=502":    "https://app.example.com/auth/callback?error=failed",
		"/oauth2/callback/google?status=200":    "",
		"/oauth2/authorize/google?status=404":   "",
	} {
		resp, err := app.Test(httptest.NewRequest(http.MethodGet, authBasePath+path, nil))
		if err != nil {
			t.Fatal(err)
		}
		if got := resp.Header.Get("Location"); got != want || (want != "" && resp.StatusCode != http.StatusFound) {
			t.Errorf("%s: %d %q, want %q", path, resp.StatusCode, got, want)
		}
	}
}
