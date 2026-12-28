package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type poolCategoryFixture struct {
	*poolFixture
	pg    postgresCategories
	items map[uuid.UUID][]connectors.MetadataItem
}

type poolCategoryPage struct {
	Data     []categoryEntry
	Metadata struct {
		Next     string `json:"next_cursor"`
		Indexing bool
		Total    int `json:"total_accounts"`
	}
	raw string
}

func poolItem(id, source, prefix string, ancestors ...string) connectors.MetadataItem {
	return connectors.MetadataItem{Object: connectors.Object{ID: id}, Name: id + ".pdf", Source: source, Prefix: prefix,
		Unlinked: source != "my_drive", Ancestors: ancestors}
}

func (f *poolCategoryFixture) source(id uuid.UUID) accountWithProvider {
	f.t.Helper()
	list, err := f.pg.Accounts(f.t.Context())
	if err != nil {
		f.t.Fatal(err)
	}
	i := slices.IndexFunc(list, func(a categoryAccount) bool { return a.ID == id })
	if i < 0 {
		f.t.Fatal("missing account")
	}
	return list[i].accountWithProvider
}

func (f *poolCategoryFixture) scan(ids ...uuid.UUID) {
	f.t.Helper()
	for _, id := range ids {
		a := f.source(id)
		p := &googleScanFixture{listDrives: func(string) ([]connectors.GoogleDriveSource, string, error) { return nil, "", nil }}
		p.google = func(_, _ string, delta bool) (connectors.GoogleCategoryPage, error) {
			page := connectors.GoogleCategoryPage{Watermark: "mark"}
			if !delta {
				page.Items = f.items[id]
			}
			return page, nil
		}
		s := categoryScanner{store: f.pg, connect: func(context.Context, accountWithProvider) (connectors.Connector, error) { return p, nil }}
		for i := 0; ; i++ {
			delay, err := s.step(f.t.Context(), a, &categorySample{})
			if err != nil || i > 10 {
				f.t.Fatal(i, err)
			}
			if delay > 0 {
				break
			}
		}
	}
}

func (f *poolCategoryFixture) list(ws uuid.UUID, query string, status int) (out poolCategoryPage) {
	f.t.Helper()
	res, err := f.api.Test(httptest.NewRequest("GET", "/"+ws.String()+"/categories"+query, nil))
	if err != nil {
		f.t.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode != status {
		f.t.Fatalf("%s: got %d want %d: %.300s", query, res.StatusCode, status, raw)
	}
	if status == 200 {
		var target any = &out
		if strings.HasPrefix(query, "/status") {
			target = &out.Metadata
		}
		if err := json.Unmarshal(raw, target); err != nil {
			f.t.Fatal(err)
		}
	}
	out.raw = string(raw)
	return out
}

func (p poolCategoryPage) ids() string {
	out := []string{}
	for _, e := range p.Data {
		out = append(out, e.ID)
	}
	slices.Sort(out)
	return strings.Join(out, ",")
}

func setupPoolCategories(t *testing.T) *poolCategoryFixture {
	f := &poolCategoryFixture{poolFixture: setupPools(t)}
	f.pg = postgresCategories{f.db}
	h := s3GatewayHandler{app: f.app}
	f.api.Get("/:wsId/categories", h.DriveCategories)
	f.api.Get("/:wsId/categories/status", h.DriveCategoryStatus)
	f.items = map[uuid.UUID][]connectors.MetadataItem{
		f.owner: {
			poolItem("a", "my_drive", "Shared/", "root1"), poolItem("deepfile", "my_drive", "Shared/Sub/Deep/", "deep", "sub", "root1"),
			poolItem("decoy", "my_drive", "Shared/", "samename"), poolItem("ownprivate", "my_drive", ""),
		},
		f.editor: {poolItem("a", "shared_with_me", "", "root1"), poolItem("b", "shared_with_me", "", "root1"), poolItem("loose", "shared_with_me", "")},
		// Same Google user as editor, so not a member of the pool.
		f.alias: {poolItem("aliasonly", "shared_with_me", "", "root1")},
		// Wins the duplicate of b, but sees it outside the folder.
		f.solo: {poolItem("b", "my_drive", ""), poolItem("solofile", "my_drive", "", "root1")},
	}
	return f
}

func TestCategoryPools(t *testing.T) {
	f := setupPoolCategories(t)
	f.scan(f.owner, f.editor, f.alias, f.solo)
	pool := f.create(f.editor)
	q := "?pool_id=" + pool.ID.String()

	got := f.list(f.ws, q+"&category=pdf", 200)
	if got.ids() != "a,b,deepfile" || got.Metadata.Total != 2 || got.Metadata.Indexing {
		t.Fatal(got.raw)
	}
	for _, e := range got.Data {
		if len(e.Pools) != 1 || e.Pools[0] != (categoryPool{pool.ID, "Team"}) {
			t.Fatal(e.ID, e.Pools)
		}
		// The folder filter runs before duplicates are merged.
		if want := map[string]uuid.UUID{"a": f.owner, "b": f.editor, "deepfile": f.owner}[e.ID]; e.AccountID != want.String() {
			t.Fatal(e.ID, e.AccountID)
		}
	}
	// Badges and the filter agree under every combination of other filters.
	for _, filters := range []string{"", "&source=shared_with_me", "&source=my_drive", "&accounts=" + f.editor.String(),
		"&accounts=" + f.alias.String(), "&accounts=" + f.solo.String(), "&providers=google_drive", "&providers=dropbox", "&q=DEEP"} {
		tagged := []string{}
		for _, e := range f.list(f.ws, "?category=pdf"+filters, 200).Data {
			if len(e.Pools) > 0 {
				tagged = append(tagged, e.ID)
			}
		}
		slices.Sort(tagged)
		if in := f.list(f.ws, q+"&category=pdf"+filters, 200).ids(); in != strings.Join(tagged, ",") {
			t.Fatalf("%s: filter %q badges %v", filters, in, tagged)
		}
	}
	if s := f.list(f.ws, q+"&source=shared_with_me", 200).ids(); s != "a,b" {
		t.Fatal(s)
	}
	if strings.Contains(got.raw, "root1") || strings.Contains(strings.ToLower(got.raw), "ancestors") {
		t.Fatal("folder ids leaked", got.raw)
	}
	if f.drive.lists != 0 {
		t.Fatal("browsing contacted Google")
	}

	// A nested pool adds a second badge.
	var nested poolView
	f.call("POST", "", fiber.Map{"name": "Inner", "folder": "sub", "owner_account_id": f.owner}, 201, &nested)
	if d := f.list(f.ws, q+"&q=deepfile", 200).Data; len(d) != 1 || len(d[0].Pools) != 2 || d[0].Pools[0].ID != nested.ID {
		t.Fatal(d)
	}

	set := func(status string) {
		f.exec("UPDATE storage_pool_members SET status=$1 WHERE pool_id=$2 AND account_id=$3", status, pool.ID, f.editor)
	}
	for status, want := range map[string]string{"read_only": "a,b,deepfile", "timeout": "a,b,deepfile", "quota": "a,b,deepfile", "unavailable": "a,b,deepfile",
		"denied": "a,deepfile", "missing": "a,deepfile", "identity_changed": "a,deepfile", "owner_changed": "a,deepfile"} {
		set(status)
		if ids := f.list(f.ws, q, 200).ids(); ids != want {
			t.Fatal(status, ids)
		}
	}
	set("ok")
	// An account moved off its default root no longer proves the pool folder.
	f.exec(`UPDATE storage_accounts SET settings='{"root_folder_id":"sub"}' WHERE id=$1`, f.owner)
	f.scan(f.owner)
	if ids := f.list(f.ws, q, 200).ids(); ids != "a,b" {
		t.Fatal(ids)
	}
	for _, e := range f.list(f.ws, "?category=pdf&accounts="+f.owner.String(), 200).Data {
		if len(e.Pools) != 0 {
			t.Fatal(e)
		}
	}
}

func TestCategoryPoolAccess(t *testing.T) {
	f := setupPoolCategories(t)
	for i := range 150 {
		f.items[f.owner] = append(f.items[f.owner], poolItem(fmt.Sprint("n", i), "my_drive", "", "root1"))
		f.items[f.solo] = append(f.items[f.solo], poolItem(fmt.Sprint("x", i), "my_drive", ""))
	}
	f.scan(f.owner, f.editor, f.solo)
	pool := f.create(f.editor)
	q := "?category=pdf&pool_id=" + pool.ID.String()
	first := f.list(f.ws, q, 200)
	next := q + "&cursor=" + first.Metadata.Next
	second := f.list(f.ws, next, 200)
	seen := map[string]bool{}
	for _, e := range append(first.Data, second.Data...) {
		seen[e.ID] = true
	}
	if len(first.Data) != 100 || second.Metadata.Next != "" || len(seen) != 153 || len(first.Data)+len(second.Data) != 153 {
		t.Fatal(len(first.Data), len(second.Data), len(seen))
	}
	f.list(f.ws, "?category=pdf&cursor="+first.Metadata.Next, 400) // other filters
	plain := f.list(f.ws, "?category=pdf", 200)

	status := "/status?pool_id=" + pool.ID.String()
	if s := f.list(f.ws, status, 200); s.Metadata.Total != 2 {
		t.Fatal(s.raw)
	}
	for _, path := range []string{q + "x", "/status?pool_id=bad"} {
		f.list(f.ws, path, 400)
	}
	for _, path := range []string{q, status} {
		f.list(f.other, path, 404)
		f.list(f.ws, strings.Replace(path, pool.ID.String(), uuid.NewString(), 1), 404)
	}

	// Demotion applies to the next page, not only to new listings.
	f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
	for _, path := range []string{q, next, status, "?category=pdf&pool_id=" + uuid.NewString()} {
		f.list(f.ws, path, 403)
	}
	for _, path := range []string{"?category=pdf", "?category=pdf&cursor=" + plain.Metadata.Next} {
		if p := f.list(f.ws, path, 200); len(p.Data) == 0 || strings.Contains(p.raw, `"pools"`) {
			t.Fatal("pool exposed to a member", p.raw)
		}
	}
	req := httptest.NewRequest("GET", "/"+f.ws.String()+"/categories"+status, nil)
	req.Header.Set("Accept", "text/event-stream")
	res, err := f.api.Test(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if raw, _ := io.ReadAll(res.Body); !strings.HasPrefix(string(raw), "event: revoked") {
		t.Fatal(string(raw))
	}
	f.exec("UPDATE organization_members SET role='owner' WHERE organization_id=$1", f.org)

	// Removing a member hides files only it proved and retires the cursor.
	f.call("PATCH", "/"+pool.ID.String(), fiber.Map{"member_account_ids": []uuid.UUID{}}, 200, nil)
	f.list(f.ws, next, 400)
	if ids := f.list(f.ws, q+"&q=b.pdf", 200).ids(); ids != "" {
		t.Fatal(ids)
	}
	f.call("DELETE", "/"+pool.ID.String(), nil, 200, nil)
	f.list(f.ws, q, 404)
	if p := f.list(f.ws, "?category=pdf", 200); strings.Contains(p.raw, `"pools"`) {
		t.Fatal(p.raw)
	}
}

// Files indexed before ancestry existed stay listed while they are relisted.
func TestCategoryPoolBackfill(t *testing.T) {
	f := setupPoolCategories(t)
	f.scan(f.owner, f.editor, f.solo)
	// A digest no publisher computes, so a relist cannot pick these rows up.
	f.exec("UPDATE category_paths SET ancestors='{}',digest=id::text::bytea WHERE workspace_id=$1", f.ws)
	f.exec("UPDATE category_scans SET ancestry=false WHERE account_id IN (SELECT id FROM storage_accounts WHERE workspace_id=$1)", f.ws)
	before := f.list(f.ws, "?category=pdf", 200).ids()
	owner := f.source(f.owner)
	inflight, err := f.pg.Read(t.Context(), owner)
	if err != nil {
		t.Fatal(err)
	}
	pool := f.create(f.editor)
	q := "?pool_id=" + pool.ID.String()
	if got := f.list(f.ws, q, 200); len(got.Data) != 0 || !got.Metadata.Indexing {
		t.Fatal(got.raw)
	}
	if after := f.list(f.ws, "?category=pdf", 200).ids(); after != before {
		t.Fatal("lost files", after)
	}
	if err := f.pg.Write(t.Context(), owner, inflight, categoryBatch{Generation: uuid.New(), Complete: true}); !errors.Is(err, errCategoryChanged) {
		t.Fatal("stale page published", err)
	}
	revision := func(id uuid.UUID) (n int64) {
		if err := f.db.QueryRow("SELECT revision FROM category_scans WHERE account_id=$1", id).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return
	}
	solo := revision(f.solo)
	f.scan(f.owner, f.editor)
	if got := f.list(f.ws, q, 200); got.ids() != "a,b,deepfile" || got.Metadata.Indexing {
		t.Fatal(got.raw)
	}
	if after := f.list(f.ws, "?category=pdf", 200).ids(); after != before || revision(f.solo) != solo {
		t.Fatal(after)
	}
	// Joining another pool must not relist an account again.
	done := revision(f.owner)
	f.call("POST", "", fiber.Map{"name": "Inner", "folder": "sub", "owner_account_id": f.owner}, 201, nil)
	if revision(f.owner) != done {
		t.Fatal("relisted twice")
	}
}
