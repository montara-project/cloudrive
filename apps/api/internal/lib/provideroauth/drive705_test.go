package provideroauth

import (
	"context"
	"golang.org/x/oauth2"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

type google705Transport struct{ t *testing.T }

func (g google705Transport) RoundTrip(r *http.Request) (*http.Response, error) {
	w := httptest.NewRecorder()
	w.Header().Set("Content-Type", "application/json")
	switch r.URL.Path {
	case "/token":
		if err := r.ParseForm(); err != nil || r.Form.Has("scope") {
			g.t.Fatal("unexpected token scope", err)
		}
		switch r.Form.Get("grant_type") {
		case "authorization_code":
			w.WriteString(`{"access_token":"first","refresh_token":"legacy","scope":"https://www.googleapis.com/auth/drive","expires_in":3600}`)
		case "refresh_token":
			if r.Form.Get("refresh_token") != "legacy" {
				g.t.Fatal("wrong refresh token")
			}
			w.WriteString(`{"access_token":"second","expires_in":3600}`)
		default:
			g.t.Fatal("unknown grant")
		}
	case "/drive/v3/about":
		w.WriteString(`{"user":{"emailAddress":"test@example.test"}}`)
	default:
		g.t.Fatal("unexpected provider call")
	}
	return w.Result(), nil
}

func TestGoogleDrive705LegacyGrant(t *testing.T) {
	client := &http.Client{Transport: google705Transport{t}}
	ctx := context.WithValue(t.Context(), oauth2.HTTPClient, client)
	flow := NewGoogleDriveFlow(googleConfig(), "https://cloudrive.test", client)
	auth, err := url.Parse(flow.AuthorizationURL("state"))
	if err != nil || !strings.Contains(auth.Query().Get("scope"), "https://www.googleapis.com/auth/drive.activity.readonly") {
		t.Fatal("missing Activity consent")
	}
	flow.conf.Endpoint.TokenURL = "https://oauth.test/token"
	old, profile, err := flow.Exchange(ctx, "test")
	if err != nil || profile.Email != "test@example.test" || old.Scope != "https://www.googleapis.com/auth/drive" {
		t.Fatal("legacy grant", err)
	}
	old.ExpiresAt = "2000-01-01T00:00:00Z"
	renewed, err := Refresh(ctx, flow, old)
	if err != nil || renewed.AccessToken != "second" || renewed.RefreshToken != "legacy" {
		t.Fatal("legacy refresh", err)
	}
}
