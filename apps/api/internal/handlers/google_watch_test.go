package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func TestGoogleWatchAddress(t *testing.T) {
	for _, origin := range []string{"", "http://api.example.org", "https://localhost:8080", "https://127.0.0.1", "https://bogus@api.example.org", "https://api.example.org/?secret=x", "https://api.example.org/v1"} {
		if watchAddress(origin) != "" {
			t.Errorf("accepted %s", origin)
		}
	}
	if watchAddress("https://api.example.org/") != "https://api.example.org"+GoogleWatchPath {
		t.Fatal("wrong callback")
	}
}

type watchTransport func(*http.Request) (*http.Response, error)

func (f watchTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func watchResponse(status int, body string) *http.Response {
	return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body))}
}
func watchAccess(context.Context, uuid.UUID) (string, error) { return "access", nil }

func TestGoogleWatchFailures(t *testing.T) {
	for _, tc := range []struct {
		status int
		body   string
		want   error
	}{
		{403, `{"reason":"rateLimitExceeded"}`, errWatchQuota},
		{429, "", errWatchQuota},
		{403, "forbidden", errWatchRequest},
		{404, "", errWatchRequest},
		{500, "", errWatchRequest},
		{200, `{"id":"wrong","resourceId":"x"}`, errWatchRequest},
	} {
		w := googleWatcher{access: watchAccess, client: &http.Client{Transport: watchTransport(func(*http.Request) (*http.Response, error) { return watchResponse(tc.status, tc.body), nil })}}
		if _, _, err := w.post(t.Context(), watchJob{id: uuid.New()}, "secret"); !errors.Is(err, tc.want) {
			t.Fatalf("%d: %v", tc.status, err)
		}
	}
}

// TEST_WATCH_DSN must point to an isolated, empty PostgreSQL database
// migrated through 19. All provider traffic is intercepted in memory.
func TestGoogleWatchPostgres(t *testing.T) {
	dsn := os.Getenv("TEST_WATCH_DSN")
	if dsn == "" {
		t.Skip("set TEST_WATCH_DSN")
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	db, err := sql.Open("pgx", dsn)
	must(err)
	defer db.Close()
	exec := func(q string, args ...any) { t.Helper(); _, err := db.Exec(q, args...); must(err) }
	user, org, ws, pid, account := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	exec("INSERT INTO users(id,email,first_name) VALUES($1,$2,'test')", user, user.String()+"@example.invalid")
	defer exec("DELETE FROM users WHERE id=$1", user)
	exec("INSERT INTO organizations(id,name,slug,created_by) VALUES($1,'test',$2,$3)", org, org.String(), user)
	defer exec("DELETE FROM organizations WHERE id=$1", org)
	exec("INSERT INTO workspaces(id,organization_id,name,slug,created_by) VALUES($1,$2,'test','test',$3)", ws, org, user)
	exec("INSERT INTO providers(id,slug,name,protocol,auth_type) VALUES($1,'google_drive','Test','oauth2_cloud','oauth2') ON CONFLICT(slug) DO NOTHING", pid)
	defer exec("DELETE FROM providers WHERE id=$1", pid)
	exec(`INSERT INTO storage_accounts(id,organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,status)
 SELECT $1,$2,$3,id,$4,'test','test','active' FROM providers WHERE slug='google_drive'`, account, org, ws, user)
	defer exec("DELETE FROM storage_accounts WHERE id=$1", account)
	exec(`INSERT INTO category_scans(account_id,revision,generation,indexed,failure,partial,page_token) VALUES($1,1,gen_random_uuid(),true,'',false,'token-')`, account)
	exec(`INSERT INTO category_drive_scans(account_id,drive_id,page_token) VALUES($1,'d','token-d')`, account)
	address := "https://api.example.org" + GoogleWatchPath
	type channel struct{ ID, Token, Address, Type, Expiration, ResourceID string }
	notify := func(ch channel, state string, n, want int) string {
		t.Helper()
		// A new handler for every delivery simulates a restart or different replica.
		server := fiber.New()
		var logs strings.Builder
		server.Post(GoogleWatchPath, watchCallback(db, address, slog.New(slog.NewTextHandler(&logs, nil))))
		req := httptest.NewRequest("POST", GoogleWatchPath, nil)
		for key, val := range map[string]string{"Channel-ID": ch.ID, "Channel-Token": ch.Token, "Resource-ID": ch.ResourceID, "Resource-State": state, "Message-Number": strconv.Itoa(n)} {
			req.Header.Set("X-Goog-"+key, val)
		}
		res, err := server.Test(req)
		must(err)
		defer res.Body.Close()
		if want == 403 && (!strings.Contains(logs.String(), "reason=") || ch.Token != "" && strings.Contains(logs.String(), ch.Token)) {
			t.Fatal("expected a safe rejection reason")
		}
		if res.StatusCode != want {
			t.Fatalf("state %s: got %d want %d", state, res.StatusCode, want)
		}
		return logs.String()
	}
	channels := map[string]channel{}
	calls, stops := 0, 0
	quota := false
	client := &http.Client{Transport: watchTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		var ch channel
		must(json.NewDecoder(r.Body).Decode(&ch))
		if r.Method != "POST" || r.Header.Get("Authorization") != "Bearer access" || r.URL.Host != "www.googleapis.com" {
			t.Fatal("bad request")
		}
		if r.URL.Path == "/drive/v3/channels/stop" {
			if ch.ResourceID != "r-"+ch.ID {
				t.Fatal("wrong stop target")
			}
			stops++
			return watchResponse(204, ""), nil
		}
		q := r.URL.Query()
		drive := q.Get("driveId")
		if r.URL.Path != "/drive/v3/changes/watch" || q.Get("pageToken") != "token-"+drive || q.Get("supportsAllDrives") != "true" || ch.Address != address || ch.Type != "web_hook" {
			t.Fatal("wrong watch")
		}
		if quota {
			return watchResponse(403, "userRateLimitExceeded"), nil
		}
		ch.ResourceID = "r-" + ch.ID
		notify(ch, "sync", 1, 204)
		channels[drive] = ch
		return watchResponse(200, fmt.Sprintf(`{"id":%q,"resourceId":%q,"expiration":%q}`, ch.ID, ch.ResourceID, ch.Expiration)), nil
	})}
	step := func(want error) {
		t.Helper()
		exec("UPDATE google_watch_schedule SET due=now()")
		w := googleWatcher{db, address, client, watchAccess}
		delay, err := w.runOnce(t.Context())
		if !errors.Is(err, want) || want != nil && delay < time.Minute {
			t.Fatalf("step %v %v", delay, err)
		}
	}
	wakes := func(want int) {
		t.Helper()
		var n int
		must(db.QueryRow("SELECT count(*) FROM category_watch_wakes WHERE account_id=$1 AND drive_id='d'", account).Scan(&n))
		if n != want {
			t.Fatalf("wakes %d", n)
		}
	}
	step(nil)
	step(nil)
	step(nil)
	if calls != 2 || len(channels) != 2 {
		t.Fatal("restart registered duplicates")
	}
	old := channels["d"]
	bad := old
	bad.Token = ""
	notify(bad, "changed", 2, 403)
	bad = old
	bad.ID = uuid.NewString()
	if !strings.Contains(notify(bad, "changed", 2, 403), "unknown_channel") {
		t.Fatal("missing unknown channel reason")
	}
	bad = old
	bad.ResourceID = "wrong"
	notify(bad, "changed", 2, 403)
	bad = old
	bad.Token = strings.Repeat("x", 43)
	notify(bad, "changed", 2, 403)
	notify(bad, "sync", 1, 403)
	notify(old, "invalid", 2, 403)
	notify(old, "sync", 100, 204)
	wakes(0)
	for n := 2; n <= 64; n++ {
		notify(old, "changed", n, 204)
	}
	wakes(1)
	exec("DELETE FROM category_watch_wakes WHERE account_id=$1", account)
	notify(old, "change", 64, 204)
	wakes(0)
	exec("UPDATE google_watch_channels SET created_at=now()-interval '1 day',expires_at=now()+interval '5 min' WHERE drive_id='d'")
	exec("UPDATE category_drive_scans SET failure='quota' WHERE account_id=$1", account)
	step(nil)
	if calls != 2 {
		t.Fatal("ignored scanner quota")
	}
	exec("UPDATE category_drive_scans SET failure='' WHERE account_id=$1", account)
	quota = true
	step(errWatchQuota)
	notify(old, "change", 65, 204)
	wakes(1)
	quota = false
	step(nil)
	if calls != 3 {
		t.Fatal("ignored retry")
	}
	exec("DELETE FROM google_watch_retries WHERE account_id=$1", account)
	step(nil)
	if !strings.Contains(notify(old, "changed", 66, 403), "retired_or_expired") {
		t.Fatal("missing retired channel reason")
	}
	step(nil)
	if stops != 1 {
		t.Fatal("old channel not stopped")
	}
	exec("DELETE FROM category_drive_scans WHERE account_id=$1", account)
	notify(channels["d"], "changed", 67, 403)
	step(nil)
	if stops != 2 {
		t.Fatal("removed drive not stopped")
	}
	notify(channels[""], "changed", 3, 204)
	exec("UPDATE category_scans SET failure='denied' WHERE account_id=$1", account)
	notify(channels[""], "changed", 4, 403)
	before := calls
	step(nil)
	if calls != before {
		t.Fatal("denied account contacted provider")
	}
	exec("UPDATE category_scans SET failure='' WHERE account_id=$1", account)
	step(nil)
	notify(channels[""], "changed", 5, 204)
	exec(`UPDATE storage_accounts SET settings='{"root_folder_id":"custom"}' WHERE id=$1`, account)
	notify(channels[""], "changed", 4, 403)
	wakes(0)
	before = calls
	step(nil)
	if calls != before {
		t.Fatal("custom root contacted provider")
	}
}
