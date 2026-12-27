package connectors

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestPCConnectFailures(t *testing.T) {
	for _, tc := range []struct {
		code       int
		hint, want string
	}{
		{1000, "", "Login required"}, {2000, "", "Forgot password"}, {2003, "", "Access denied"}, {2005, "", "root_prefix"}, {2008, "", "quota exceeded"},
		{2205, "", "Session expired"}, {2229, "", "Session expired"}, {2297, "", "Two-step"}, {2306, "", "Account verification"},
		{2321, "", "Wrong region"}, {2321, `,"location":{"id":1}`, "Select United States"}, {2321, `,"location":{"id":2}`, "Select Europe"},
		{2000, `,"hostname":"eapi.pcloud.com"`, "Select Europe"}, {2330, "", "moving between regions"}, {4000, "", "Too many"}, {5000, "", "Internal provider error"}, {4999, "", "Request rejected"},
	} {
		t.Run(fmt.Sprint(tc.code), func(t *testing.T) {
			var n atomic.Int32
			c := pcMock(t, func(w http.ResponseWriter, r *http.Request) {
				n.Add(1)
				if r.URL.Path != "/userinfo" || r.PostForm.Get("getauth") != "1" {
					t.Error("unexpected login")
				}
				if tc.code == 2000 {
					w.WriteHeader(401)
				}
				fmt.Fprintf(w, `{"result":%d,"error":"reflected-secret"%s}`, tc.code, tc.hint)
			})
			c.auth, c.email, c.password = "", "test@example.invalid", "fake"
			msg := PCloudConnectMessage(probeQuota(t.Context(), c))
			if !strings.Contains(msg, tc.want) || !strings.Contains(msg, fmt.Sprint(tc.code)) || strings.Contains(msg, "reflected-secret") {
				t.Fatal(msg)
			}
			if !strings.Contains(PCloudConnectMessage(probeQuota(t.Context(), c)), "60 seconds") || n.Load() != 1 {
				t.Fatal("cooldown")
			}
		})
	}
}
func TestPCLogSafety(t *testing.T) {
	old := slog.Default()
	t.Cleanup(func() { slog.SetDefault(old) })
	var logs bytes.Buffer
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, nil)))
	for _, msg := range []string{"Log in failed.", "secret-email secret-password secret-token secret-digest"} {
		c := pcMock(t, func(w http.ResponseWriter, r *http.Request) {
			fmt.Fprintf(w, `{"result":2000,"error":%q,"auth":"secret-token","digest":"secret-digest","hostname":"secret-email"}`, msg)
		})
		if !errors.Is(probeQuota(t.Context(), c), ErrDenied) {
			t.Fatal("denied")
		}
	}
	for _, part := range []string{"host=eapi.pcloud.com", "result=2000", `error="Log in failed."`, "redacted"} {
		if !strings.Contains(logs.String(), part) {
			t.Fatal("missing", part)
		}
	}
	if strings.Contains(logs.String(), "secret") {
		t.Fatal("secret leaked")
	}
}
func TestPCProbeFolder(t *testing.T) {
	c := pcMock(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/userinfo":
			fmt.Fprint(w, `{"result":0,"quota":10,"usedquota":0}`)
		case "/listfolder":
			fmt.Fprint(w, `{"result":0,"metadata":{"folderid":0,"contents":[]}}`)
		default:
			t.Error("unexpected path")
		}
	})
	c.root = "missing"
	err := probeQuota(t.Context(), c)
	if !errors.Is(err, ErrMissing) || !strings.Contains(PCloudConnectMessage(err), "root_prefix") {
		t.Fatal(err)
	}
}
func TestPCProbeCooldown(t *testing.T) {
	key := identity("pcloud", AccountInput{}, Credentials{"email": "", "auth": "test"})
	r := Registry{attempts: map[[32]byte]time.Time{key: time.Now().Add(time.Minute)}}
	_, err := r.Probe(t.Context(), AccountInput{}, "pcloud", []byte(`{"auth":"test"}`))
	if err != errPCBackoff || !strings.Contains(PCloudConnectMessage(err), "No new request") {
		t.Fatal(err)
	}
}

func TestPCLoginAndQuotaDiagnostics(t *testing.T) {
	const email = "User+qa@example.invalid"
	const password = "  REPLACE_+&=%#?é漢🦊\"\\ : /  "
	for _, tc := range []struct {
		phase, mode, want string
		calls             int32
	}{
		{"password_login", "password", "Forgot password", 1},
		{"token_quota", "password", "issued a login token", 2},
		{"token_quota", "api_token", "rejected the API token", 1},
	} {
		t.Run(tc.phase+"_"+tc.mode, func(t *testing.T) {
			old := slog.Default()
			t.Cleanup(func() { slog.SetDefault(old) })
			var logs bytes.Buffer
			slog.SetDefault(slog.New(slog.NewTextHandler(&logs, nil)))
			var calls atomic.Int32
			mock := pcMock(t, func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				v := r.PostForm
				if r.URL.Path != "/userinfo" {
					t.Error("unexpected path")
				}
				if v.Get("getauth") == "1" {
					if v.Get("username") != email || v.Get("password") != password {
						t.Error("credentials changed")
					}
					if tc.phase == "token_quota" {
						fmt.Fprint(w, `{"result":0,"auth":"test"}`)
						return
					}
				} else if v.Get("getquota") != "1" || v.Get("auth") != "test" || v.Has("password") {
					t.Error("malformed quota request")
				}
				fmt.Fprint(w, `{"result":2000,"error":"reflected-secret"}`)
			})
			creds := Credentials{"email": " \t" + email + " ", "password": password}
			if tc.mode == "api_token" {
				creds = Credentials{"auth": "test"}
			}
			c, err := newPCloudConnector(AccountInput{}, creds)
			if err != nil {
				t.Fatal(err)
			}
			c.client = mock.client
			msg := PCloudConnectMessage(probeQuota(t.Context(), c))
			if !strings.Contains(msg, tc.want) || !strings.Contains(msg, "2000") || calls.Load() != tc.calls {
				t.Fatal("wrong phase or message")
			}
			for _, part := range []string{"phase=" + tc.phase, "mode=" + tc.mode, "result=2000"} {
				if !strings.Contains(logs.String(), part) {
					t.Fatal("missing", part)
				}
			}
			for _, secret := range []string{email, "REPLACE_", "test", "reflected-secret"} {
				if strings.Contains(logs.String()+msg, secret) {
					t.Fatal("leak")
				}
			}
		})
	}
}
func TestPCTrimBeforeBackoff(t *testing.T) {
	key := identity("pcloud", AccountInput{}, Credentials{"email": "qa@example.invalid", "auth": ""})
	r := Registry{attempts: map[[32]byte]time.Time{key: time.Now().Add(time.Minute)}}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	_, err := r.Probe(ctx, AccountInput{}, "pcloud", []byte(`{"email":" qa@example.invalid ","password":" REPLACE_ "}`))
	if !errors.Is(err, errPCBackoff) {
		t.Fatal("email whitespace bypasses cooldown")
	}
	if !ValidSettings("pcloud", []byte(`{"root_prefix":"REPLACE_docs"}`)) || ValidSettings("s3_compatible", []byte(`{"region":"REPLACE_region"}`)) {
		t.Fatal("placeholder scope")
	}
}
