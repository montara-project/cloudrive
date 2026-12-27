package connectors

import (
	"bytes"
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
