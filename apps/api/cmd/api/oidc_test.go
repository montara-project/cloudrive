package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	authulamodels "github.com/Authula/authula/models"
	"github.com/google/uuid"
)

func TestDiscoverOIDC(t *testing.T) {
	t.Run("valid discovery document", func(t *testing.T) {
		var srv *httptest.Server
		srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/.well-known/openid-configuration" {
				http.NotFound(w, r)
				return
			}
			_ = json.NewEncoder(w).Encode(oidcDiscovery{
				Issuer:                srv.URL,
				AuthorizationEndpoint: srv.URL + "/authorize",
				TokenEndpoint:         srv.URL + "/token",
				UserinfoEndpoint:      srv.URL + "/userinfo",
			})
		}))
		defer srv.Close()

		d, err := discoverOIDC(context.Background(), srv.Client(), srv.URL)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if d.AuthorizationEndpoint != srv.URL+"/authorize" || d.TokenEndpoint != srv.URL+"/token" || d.UserinfoEndpoint != srv.URL+"/userinfo" {
			t.Fatalf("unexpected endpoints: %+v", d)
		}
	})

	t.Run("rejects issuer mismatch", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			_ = json.NewEncoder(w).Encode(oidcDiscovery{
				Issuer:                "https://other.example.com",
				AuthorizationEndpoint: "https://other.example.com/auth",
				TokenEndpoint:         "https://other.example.com/token",
				UserinfoEndpoint:      "https://other.example.com/userinfo",
			})
		}))
		defer srv.Close()

		if _, err := discoverOIDC(context.Background(), srv.Client(), srv.URL); err == nil {
			t.Fatal("expected error on issuer mismatch")
		}
	})

	t.Run("rejects missing endpoints", func(t *testing.T) {
		var srv *httptest.Server
		srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			_ = json.NewEncoder(w).Encode(oidcDiscovery{
				Issuer:                srv.URL,
				AuthorizationEndpoint: srv.URL + "/auth",
			})
		}))
		defer srv.Close()

		if _, err := discoverOIDC(context.Background(), srv.Client(), srv.URL); err == nil {
			t.Fatal("expected error when token/userinfo endpoints are missing")
		}
	})
}

func TestOIDCGate(t *testing.T) {
	newReqCtx := func(id uuid.UUID, redirect string) *authulamodels.RequestContext {
		req := httptest.NewRequest(http.MethodGet, "/v1/auth/oauth2/callback/oidc", nil)
		return &authulamodels.RequestContext{
			Request:     req,
			Path:        req.URL.Path,
			RedirectURL: redirect,
			Actor:       &authulamodels.Actor{ID: id.String(), Type: authulamodels.ActorUser},
			Values: map[string]any{
				authulamodels.ContextAuthSuccess.String():  true,
				authulamodels.ContextSessionToken.String(): "tok",
			},
		}
	}

	t.Run("new user refused and removed when autoProvision is false", func(t *testing.T) {
		id := uuid.New()
		removed := false
		gate := oidcGate{
			autoProvision:   false,
			requireVerified: true,
			isNew:           func(string) bool { return true },
			user: func(context.Context, string) (*authulamodels.User, error) {
				return &authulamodels.User{ID: id.String(), EmailVerified: true}, nil
			},
			remove: func(_ context.Context, got uuid.UUID) error {
				removed = got == id
				return nil
			},
		}
		rc := newReqCtx(id, "https://app.example.com/auth/callback")
		if err := gate.hook(rc); err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if !removed {
			t.Fatal("expected newly created user to be removed")
		}
		if !rc.Handled || !strings.Contains(rc.RedirectURL, "error=no-access") {
			t.Fatalf("expected refusal redirect with error=no-access, got handled=%v redirect=%q", rc.Handled, rc.RedirectURL)
		}
	})

	t.Run("new user with unverified email refused when requireVerified is true", func(t *testing.T) {
		id := uuid.New()
		removed := false
		gate := oidcGate{
			autoProvision:   true,
			requireVerified: true,
			isNew:           func(string) bool { return true },
			user: func(context.Context, string) (*authulamodels.User, error) {
				return &authulamodels.User{ID: id.String(), EmailVerified: false}, nil
			},
			remove: func(_ context.Context, _ uuid.UUID) error {
				removed = true
				return nil
			},
		}
		rc := newReqCtx(id, "")
		if err := gate.hook(rc); err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if !removed || !rc.Handled || rc.ResponseStatus != http.StatusForbidden {
			t.Fatalf("expected 403 refusal and removal, got removed=%v handled=%v status=%d", removed, rc.Handled, rc.ResponseStatus)
		}
	})

	t.Run("new verified user allowed when autoProvision is true", func(t *testing.T) {
		id := uuid.New()
		gate := oidcGate{
			autoProvision:   true,
			requireVerified: true,
			isNew:           func(string) bool { return true },
			user: func(context.Context, string) (*authulamodels.User, error) {
				return &authulamodels.User{ID: id.String(), EmailVerified: true}, nil
			},
			remove: func(context.Context, uuid.UUID) error {
				t.Fatal("remove should not be called")
				return nil
			},
		}
		rc := newReqCtx(id, "https://app.example.com/auth/callback")
		if err := gate.hook(rc); err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if rc.Handled {
			t.Fatal("expected verified auto-provisioned user to be allowed")
		}
	})

	t.Run("existing unverified user refused when requireVerified is true", func(t *testing.T) {
		id := uuid.New()
		gate := oidcGate{
			autoProvision:   true,
			requireVerified: true,
			isNew:           func(string) bool { return false },
			user: func(context.Context, string) (*authulamodels.User, error) {
				return &authulamodels.User{ID: id.String(), EmailVerified: false}, nil
			},
			remove: func(context.Context, uuid.UUID) error {
				t.Fatal("existing user must not be deleted")
				return nil
			},
		}
		rc := newReqCtx(id, "https://app.example.com/auth/callback")
		if err := gate.hook(rc); err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if !rc.Handled || !strings.Contains(rc.RedirectURL, "error=no-access") {
			t.Fatalf("expected refusal redirect, got handled=%v redirect=%q", rc.Handled, rc.RedirectURL)
		}
	})
}
