package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/config"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/middlewares"
	"cloudrive/api/internal/repositories"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"golang.org/x/oauth2"
)

func TestUnifiedSearchIndexMerge(t *testing.T) {
	account := func(slug string) accountWithProvider {
		var a accountWithProvider
		a.ID, a.Provider.Slug = uuid.New(), slug
		return a
	}
	google, local, stale, broken := account("google_drive"), account("local"), account("local"), account("google_drive")
	accounts := []accountWithProvider{google, local, stale, broken}
	entry := func(a accountWithProvider, id, name string) DriveEntry {
		return DriveEntry{ID: id, Name: name, AccountID: a.ID.String(), ProviderSlug: a.Provider.Slug}
	}
	now := time.Now().UTC().Truncate(time.Second)
	index := map[string]*searchIndex{
		google.ID.String(): {fresh: true, updated: now, entries: []DriveEntry{entry(google, "g1", "old name"), entry(google, "g2", "file")}},
		local.ID.String():  {fresh: true, more: true, updated: now.Add(-time.Minute), entries: []DriveEntry{entry(local, "", "a")}},
		stale.ID.String():  {updated: now.Add(-time.Hour), entries: []DriveEntry{entry(stale, "", "deleted")}},
		broken.ID.String(): {updated: now.Add(-2 * time.Hour), entries: []DriveEntry{entry(broken, "g1", "kept"), entry(broken, "g3", "both")}},
	}
	live, tokens := liveSearch(accounts, index, nil)
	if len(live) != 3 || live[0].ID != google.ID || live[1].ID != stale.ID || tokens[google.ID.String()] != searchFoldersToken || tokens[broken.ID.String()] != "" {
		t.Fatal(live, tokens)
	}
	if view, token := googleSearchView("folders:next"); view != "search-folders" || token != "next" {
		t.Fatal(view, token)
	}
	result := driveCollection{
		entries:   []DriveEntry{entry(google, "g1", "new name"), entry(stale, "", "current"), entry(broken, "g3", "both")},
		truncated: []string{broken.ID.String()},
	}
	meta := mergeSearchIndex(&result, accounts, index)
	var names []string
	for _, e := range result.entries {
		names = append(names, e.Name)
	}
	// Live rows win, a finished live search ignores its stale index, and each account keeps its own copy.
	if want := []string{"new name", "current", "both", "file", "a", "kept"}; !slices.Equal(names, want) {
		t.Fatal(names)
	}
	if meta["indexed_accounts"] != 3 || meta["live_accounts"] != 2 || meta["index_updated_at"] != now.Add(-2*time.Hour).Format(time.RFC3339) || !slices.Contains(result.truncated, local.ID.String()) {
		t.Fatal(meta, result.truncated)
	}
	if meta = mergeSearchIndex(&driveCollection{}, accounts, nil); meta["live_accounts"] != 4 || meta["index_updated_at"] != nil {
		t.Fatal(meta)
	}
}

func TestDeniedSearchHidesIndex(t *testing.T) {
	var a accountWithProvider
	a.ID, a.Provider.Slug = uuid.New(), "google_drive"
	id := a.ID.String()
	for reason, want := range map[string]int{"denied": 0, "timeout": 1} {
		for _, fresh := range []bool{true, false} {
			index := map[string]*searchIndex{id: {fresh: fresh, updated: time.Now(), entries: []DriveEntry{{ID: "x", Name: "secret", AccountID: id, ProviderSlug: "google_drive"}}}}
			result := driveCollection{failed: []driveFailure{{AccountID: id, Reason: reason}}}
			if meta := mergeSearchIndex(&result, []accountWithProvider{a}, index); len(result.entries) != want || meta["indexed_accounts"] != want {
				t.Fatal(reason, fresh, result.entries, meta)
			}
		}
	}
}

type indexedSearchTransport struct{ queries *[]string }

func (s indexedSearchTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	reply := func(data string) (*http.Response, error) {
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(data))}, nil
	}
	if r.URL.Path == "/drive/v3/files/root" {
		return reply(`{"id":"actual"}`)
	}
	q := r.URL.Query().Get("q")
	*s.queries = append(*s.queries, q+r.URL.Query().Get("pageToken"))
	if strings.Contains(q, "mimeType = ") {
		if r.URL.Query().Get("pageToken") == "p2" {
			return reply(`{"files":[{"id":"dir2","name":"Report dir 2","parents":["actual"],"mimeType":"application/vnd.google-apps.folder"}]}`)
		}
		return reply(`{"nextPageToken":"p2","files":[{"id":"dir","name":"Report dir","parents":["actual"],"mimeType":"application/vnd.google-apps.folder"}]}`)
	}
	return reply(`{"files":[{"id":"live","name":"Report live","parents":["actual"]}]}`)
}

func TestUnifiedSearchIndexPostgres(t *testing.T) {
	dsn := os.Getenv("TEST_CATEGORY_DSN")
	if dsn == "" {
		t.Skip("set TEST_CATEGORY_DSN for category integration")
	}
	root := t.TempDir()
	t.Setenv("LOCAL_STORAGE_ROOT", root)
	db, err := sql.Open("pgx", dsn)
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	must(err)
	defer db.Close()
	exec := func(q string, args ...any) { t.Helper(); _, err := db.Exec(q, args...); must(err) }
	user, org, ws, other := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	exec("INSERT INTO users(id,email,first_name) VALUES($1,$2,'test')", user, user.String()+"@example.invalid")
	defer exec("DELETE FROM users WHERE id=$1", user)
	exec("INSERT INTO organizations(id,name,slug,created_by) VALUES($1,'test',$2,$3)", org, org.String(), user)
	defer exec("DELETE FROM organizations WHERE id=$1", org)
	exec("INSERT INTO organization_members(organization_id,user_id,role) VALUES($1,$2,'member')", org, user)
	exec("INSERT INTO workspaces(id,organization_id,name,slug,created_by) VALUES($1,$3,'test','a',$4),($2,$3,'other','b',$4)", ws, other, org, user)
	for slug, protocol := range map[string]string{"google_drive": "oauth2_cloud", "local": "local"} {
		id := uuid.New()
		exec("INSERT INTO providers(id,slug,name,protocol,auth_type) VALUES($1,$2,'Test',$3,'oauth2') ON CONFLICT(slug) DO NOTHING", id, slug, protocol)
		defer exec("DELETE FROM providers WHERE id=$1", id)
	}
	defer exec("DELETE FROM storage_accounts WHERE organization_id=$1", org)
	add := func(ws uuid.UUID, slug string) uuid.UUID {
		id := uuid.New()
		exec(`INSERT INTO storage_accounts(id,organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,status)
 SELECT $1,$2,$3,id,$4,'test',$5,'active' FROM providers WHERE slug=$6`, id, org, ws, user, id.String(), slug)
		return id
	}
	google, second, local, plain, foreign := add(ws, "google_drive"), add(ws, "google_drive"), add(ws, "local"), add(ws, "local"), add(other, "google_drive")
	store := newCategoryStore(db)
	accounts, err := store.Accounts(t.Context())
	must(err)
	index := func(id uuid.UUID, files ...DriveEntry) {
		t.Helper()
		i := slices.IndexFunc(accounts, func(a categoryAccount) bool { return a.ID == id })
		st, err := store.Read(t.Context(), accounts[i].accountWithProvider)
		must(err)
		must(store.Write(t.Context(), accounts[i].accountWithProvider, st, categoryBatch{Files: files, Generation: uuid.New(), Complete: true}))
	}
	file := func(id, name string) DriveEntry { return DriveEntry{ID: id, Name: name, Type: "file"} }
	discovered := func(id uuid.UUID) {
		t.Helper()
		exec("INSERT INTO category_drive_scans(account_id,drive_id,indexed) VALUES($1,'',true)", id)
	}
	index(google, file("mine", "Quarter REPORT%.pdf"), file("noise", "Budget.pdf"), file("blob", "cloudrive-"+uuid.NewString()))
	index(second, file("hidden", "Report of second.pdf"))
	index(foreign, file("foreign", "Report foreign.pdf"))
	discovered(google)
	discovered(second)
	index(local, DriveEntry{Name: "report.txt", Prefix: "docs/", Type: "file"})
	for _, key := range []string{local.String() + "/report live only.txt", plain.String() + "/a/report plain.txt"} {
		p := filepath.Join(root, key)
		must(os.MkdirAll(filepath.Dir(p), 0o700))
		must(os.WriteFile(p, []byte("x"), 0o600))
	}

	application := &app.Application{DB: db, Repositories: repositories.New(config.ConfigApp{}, db, nil)}
	application.Connectors = &connectors.Registry{GoogleClientID: "test", GoogleClientSecret: "test", Credentials: func(_ context.Context, id uuid.UUID) ([]byte, error) {
		if id == local || id == plain {
			return []byte(`{"subfolder":"` + id.String() + `"}`), nil
		}
		return []byte(`{"access_token":"test","refresh_token":"test"}`), nil
	}}
	h := s3GatewayHandler{app: application}
	var queries []string
	client := &http.Client{Transport: indexedSearchTransport{&queries}}
	api := fiber.New(fiber.Config{ErrorHandler: middlewares.ErrorHandler(slog.Default())})
	api.Use(func(c fiber.Ctx) error {
		lib.ContextSetUID(c, user)
		c.SetContext(context.WithValue(c.Context(), oauth2.HTTPClient, client))
		return c.Next()
	})
	api.Get("/:wsId", h.DriveSearch)
	type response struct {
		Data     []DriveEntry
		Metadata struct {
			Next          string `json:"next_cursor"`
			Updated       string `json:"index_updated_at"`
			Indexed, Live int
			Partial       bool
		}
	}
	search := func(query string, status int, want ...string) response {
		t.Helper()
		queries = nil
		res, err := api.Test(httptest.NewRequest("GET", "/"+ws.String()+"?term="+query, nil))
		must(err)
		defer res.Body.Close()
		raw, err := io.ReadAll(res.Body)
		must(err)
		if res.StatusCode != status {
			t.Fatalf("got %d: %s", res.StatusCode, raw)
		}
		var out response
		must(json.Unmarshal(raw, &out))
		var counts struct {
			Metadata struct {
				Indexed int `json:"indexed_accounts"`
				Live    int `json:"live_accounts"`
			}
		}
		must(json.Unmarshal(raw, &counts))
		out.Metadata.Indexed, out.Metadata.Live = counts.Metadata.Indexed, counts.Metadata.Live
		names := []string{}
		for _, e := range out.Data {
			names = append(names, e.Name)
		}
		slices.Sort(names)
		slices.Sort(want)
		if status == 200 && !slices.Equal(names, want) {
			t.Fatalf("%s: got %q want %q", query, names, want)
		}
		return out
	}

	// Indexed names, live folders, and a disk walk only for the unindexed account.
	all := search("rePORT", 200, "Quarter REPORT%.pdf", "Report of second.pdf", "report.txt", "report plain.txt", "Report dir", "Report dir")
	if m := all.Metadata; m.Indexed != 3 || m.Live != 1 || m.Partial || m.Updated == "" {
		t.Fatal(m)
	}
	if at, err := time.Parse(time.RFC3339, all.Metadata.Updated); err != nil || time.Since(at) > time.Minute {
		t.Fatal(at, err)
	}
	for _, q := range queries {
		if !strings.Contains(q, "mimeType = 'application/vnd.google-apps.folder' or mimeType = 'application/vnd.google-apps.shortcut'") {
			t.Fatal("file search was not skipped", q)
		}
	}
	// The next page continues folders only and repeats no indexed file.
	if next := search("report&cursor="+all.Metadata.Next, 200, "Report dir 2", "Report dir 2"); next.Metadata.Indexed != 0 || next.Metadata.Updated != "" || len(queries) != 2 {
		t.Fatal(next.Metadata, queries)
	}
	one := "report&account=" + google.String()
	if out := search(one, 200, "Quarter REPORT%.pdf", "Report dir"); out.Data[0].AccountID != google.String() || out.Data[0].AccountName != "test" {
		t.Fatal(out.Data)
	}
	search("t%25.pdf&account="+google.String(), 200, "Quarter REPORT%.pdf", "Report dir")
	search("r_port&account="+local.String(), 200)

	// A foreign workspace account stays unreachable, both by filter and directly in the index.
	search("report&accounts="+foreign.String(), 200)
	var leak accountWithProvider
	leak.ID = foreign
	if got, err := h.searchIndexed(t.Context(), categoryOwner{user, ws}, []accountWithProvider{leak}, "report"); err != nil || len(got) != 0 {
		t.Fatal(got, err)
	}
	leak.ID = google
	if got, err := h.searchIndexed(t.Context(), categoryOwner{uuid.New(), ws}, []accountWithProvider{leak}, "report"); err != nil || len(got) != 0 {
		t.Fatal(got, err)
	}

	// Old, partial, failed, restarted and paused indexes all fall back to live search.
	for _, change := range []string{"updated_at=now()-interval '2 hours'", "partial=true", "failure='quota'", "indexed=false"} {
		exec("UPDATE category_scans SET "+change+" WHERE account_id=$1", google)
		if m := search(one, 200, "Report live").Metadata; m.Indexed != 0 || m.Live != 1 || m.Updated != "" {
			t.Fatal(change, m)
		}
		exec("UPDATE category_scans SET updated_at=now(),partial=false,failure='',indexed=true WHERE account_id=$1", google)
	}
	// So does an unfinished, failed or old scan of a Shared Drive or of their discovery.
	exec("INSERT INTO category_drive_scans(account_id,drive_id,indexed) VALUES($1,'team',true)", google)
	search(one, 200, "Quarter REPORT%.pdf", "Report dir")
	for _, drive := range []string{"", "team"} {
		for _, change := range []string{"indexed=false", "failure='denied'", "updated_at=now()-interval '2 hours'"} {
			exec("UPDATE category_drive_scans SET "+change+" WHERE account_id=$1 AND drive_id=$2", google, drive)
			if m := search(one, 200, "Report live").Metadata; m.Indexed != 0 || m.Live != 1 {
				t.Fatal(drive, change, m)
			}
			exec("UPDATE category_drive_scans SET updated_at=now(),failure='',indexed=true WHERE account_id=$1", google)
		}
	}
	exec("DELETE FROM category_drive_scans WHERE account_id=$1", google)
	search(one, 200, "Report live") // not discovered yet
	discovered(google)
	exec("UPDATE storage_accounts SET category_paused=true WHERE id=$1", google)
	search(one, 200, "Report live")
	exec("UPDATE storage_accounts SET category_paused=false WHERE id=$1", google)
	search(one, 200, "Quarter REPORT%.pdf", "Report dir")

	// More matches than one page holds: Google pages live, other providers are capped.
	var many []DriveEntry
	for i := range driveListCap + 5 {
		many = append(many, DriveEntry{ID: uuid.NewString(), Name: "bulk.txt", Prefix: strings.Repeat("d/", i+1), Type: "file", LastModified: time.Unix(int64(i), 0)})
	}
	index(local, many...)
	index(google, many...)
	var selected []accountWithProvider
	for _, a := range accounts {
		if a.ID == local || a.ID == google {
			selected = append(selected, a.accountWithProvider)
		}
	}
	bulk, err := h.searchIndexed(t.Context(), categoryOwner{user, ws}, selected, "bulk")
	must(err)
	for _, id := range []uuid.UUID{local, google} {
		idx := bulk[id.String()]
		if idx == nil || idx.fresh != (id == local) || !idx.more || len(idx.entries) != driveListCap || !idx.entries[0].LastModified.Equal(time.Unix(driveListCap+4, 0)) {
			t.Fatalf("wrong freshness, cap or ordering for %s", id)
		}
	}
	if m := search("bulk&account="+google.String(), 200, "Report live").Metadata; m.Live != 1 {
		t.Fatal(m)
	}

	exec("DELETE FROM organization_members WHERE organization_id=$1", org)
	search(one, 403)
}
