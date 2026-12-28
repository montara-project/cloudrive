package handlers

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http/httptest"
	"os"
	"slices"
	"testing"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/config"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/middlewares"
	"cloudrive/api/internal/repositories"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// TEST_CATEGORY_DSN must name an isolated migrated PostgreSQL database.
func TestCategoryPostgres(t *testing.T) {
	dsn := os.Getenv("TEST_CATEGORY_DSN")
	if dsn == "" {
		t.Skip("set TEST_CATEGORY_DSN for category integration")
	}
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
	user, org, ws, pid, google := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	exec("INSERT INTO users(id,email,first_name) VALUES($1,$2,'test')", user, user.String()+"@example.invalid")
	defer exec("DELETE FROM users WHERE id=$1", user)
	exec("INSERT INTO organizations(id,name,slug,created_by) VALUES($1,'test',$2,$3)", org, org.String(), user)
	defer exec("DELETE FROM organizations WHERE id=$1", org)
	exec("INSERT INTO organization_members(organization_id,user_id,role) VALUES($1,$2,'owner')", org, user)
	exec("INSERT INTO workspaces(id,organization_id,name,slug,created_by) VALUES($1,$2,'test','test',$3)", ws, org, user)
	exec("INSERT INTO providers(id,slug,name,protocol,auth_type) VALUES($1,$2,'test','s3_compatible','access_key')", pid, pid.String())
	defer exec("DELETE FROM providers WHERE id=$1", pid)
	exec("INSERT INTO providers(id,slug,name,protocol,auth_type) VALUES($1,'google_drive','Test','oauth2_cloud','oauth2') ON CONFLICT(slug) DO NOTHING", google)
	defer exec("DELETE FROM providers WHERE id=$1", google)
	exec(`INSERT INTO storage_accounts(organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,status)
 SELECT $1,$2,CASE WHEN i=1 THEN (SELECT id FROM providers WHERE slug='google_drive') ELSE $3::uuid END,
 $4,'test',i::text,'active' FROM generate_series(1,200) i`, org, ws, pid, user)
	defer exec("DELETE FROM storage_accounts WHERE workspace_id=$1", ws)

	application := &app.Application{DB: db, Repositories: repositories.New(config.ConfigApp{}, db, nil)}
	h := s3GatewayHandler{app: application} // no connector registry
	api := fiber.New(fiber.Config{ErrorHandler: middlewares.ErrorHandler(slog.Default())})
	api.Use(func(c fiber.Ctx) error { lib.ContextSetUID(c, user); return c.Next() })
	api.Get("/:wsId", h.DriveCategories)
	type result struct {
		Data     []categoryEntry
		Metadata struct {
			Next                         string             `json:"next_cursor"`
			Total                        int                `json:"total_accounts"`
			Indexed                      int                `json:"indexed_accounts"`
			Failures                     []driveFailure     `json:"failed_accounts"`
			Pending                      []categoryProgress `json:"indexing_accounts"`
			Indexing, Partial, Retryable bool
		}
	}
	get := func(query string, status int) result {
		t.Helper()
		req := httptest.NewRequest("GET", "/"+ws.String()+"?category="+query, nil)
		res, err := api.Test(req)
		must(err)
		defer res.Body.Close()
		raw, err := io.ReadAll(res.Body)
		must(err)
		if res.StatusCode != status || bytes.Contains(raw, []byte("private-token")) {
			t.Fatalf("got %d wanted %d: %.300s", res.StatusCode, status, raw)
		}
		var out result
		must(json.Unmarshal(raw, &out))
		return out
	}
	if m := get("gallery", 200).Metadata; m.Total != 200 || len(m.Pending) != 200 || !m.Pending[0].Queued || m.Pending[0].UpdatedAt != "" || !m.Indexing || m.Partial || m.Indexed != 0 || m.Retryable {
		t.Fatal(m)
	}
	ctx := t.Context()
	store := newCategoryStore(db)
	accounts, err := store.Accounts(ctx)
	must(err)
	accounts = slices.DeleteFunc(accounts, func(a categoryAccount) bool { return a.WorkspaceID != ws })
	if len(accounts) != 200 {
		t.Fatal(len(accounts))
	}
	read := func(a accountWithProvider) categoryState {
		t.Helper()
		st, err := store.Read(ctx, a)
		must(err)
		return st
	}
	files := []DriveEntry{{ID: "one", Name: "Same%_.pdf", Type: "file"}, {ID: "two", Name: "Same%_.pdf", Prefix: "dir/", Type: "file"}}
	for i := range 98 {
		files = append(files, DriveEntry{ID: fmt.Sprint(i), Type: "file", Name: fmt.Sprintf("photo%d.jpg", i)})
	}
	var g, local accountWithProvider
	for _, src := range accounts {
		a := src.accountWithProvider
		if a.Provider.Slug == "google_drive" {
			g = a
		} else {
			local = a
		}
		batch := categoryBatch{Files: files, Generation: uuid.New(), Complete: true, Checkpoint: []byte("private-token")}
		if a.Provider.Slug == "google_drive" {
			batch.Files = slices.Clone(files)
			batch.Files[1].Prefix = ""
		}
		must(store.Write(ctx, a, read(a), batch))
	}
	assertFiles := func(a accountWithProvider, want int) {
		t.Helper()
		var stored, actual int
		must(db.QueryRow(`SELECT file_count,(SELECT count(*) FROM category_files WHERE account_id=$1)
        FROM category_scans WHERE account_id=$1`, a.ID).Scan(&stored, &actual))
		if stored != want || actual != want {
			t.Fatalf("file_count=%d rows=%d want=%d", stored, actual, want)
		}
	}
	for _, a := range accounts {
		assertFiles(a.accountWithProvider, 100)
	}
	for _, kind := range []string{"gallery", "documents", "gallery&q=no-match"} {
		var times []time.Duration
		for range 50 {
			start := time.Now()
			out := get(kind, 200)
			times = append(times, time.Since(start))
			if out.Metadata.Indexed != 200 || len(out.Metadata.Pending) != 0 || out.Metadata.Indexing || out.Metadata.Partial {
				t.Fatal(out.Metadata)
			}
			if kind == "gallery&q=no-match" && len(out.Data) != 0 || kind != "gallery&q=no-match" && len(out.Data) != 100 {
				t.Fatal(kind, len(out.Data))
			}
		}
		slices.Sort(times)
		t.Logf("200 accounts x 100 files, %s, 50 HTTP requests p50=%s p95=%s", kind, times[24], times[47])
	}
	first := get("documents", 200)
	cursor := first.Metadata.Next
	seen := map[string]bool{}
	page := first
	for {
		for _, f := range page.Data {
			key := f.AccountID + f.ID
			if seen[key] || f.Category != "pdf" {
				t.Fatal(f)
			}
			seen[key] = true
		}
		if page.Metadata.Next == "" {
			break
		}
		page = get("documents&cursor="+page.Metadata.Next, 200)
	}
	if cursor == "" || len(seen) != 400 {
		t.Fatal(len(seen))
	}
	get("gallery&cursor="+cursor, 400)
	get("documents&accounts="+g.ID.String()+"&cursor="+cursor, 400)
	if len(get("gallery&q=%25_", 200).Data) != 0 {
		t.Fatal("SQL wildcard matched")
	}
	if m := get("pdf&providers=google_drive&q=SAME%25_", 200); len(m.Data) != 2 || m.Metadata.Total != 1 {
		t.Fatal(m)
	}
	if m := get("gallery&accounts=unknown", 200); m.Metadata.Total != 0 || len(m.Data) != 0 {
		t.Fatal(m)
	}
	filter := "documents&accounts=" + g.ID.String()
	exec("UPDATE storage_accounts SET display_name='new' WHERE id=$1", g.ID)
	if out := get(filter, 200); len(out.Data) != 2 || out.Data[0].AccountName != "new" {
		t.Fatal(out)
	}
	old := read(g)
	batch := categoryBatch{Delta: true, Complete: true, Removed: []string{"one"}, Files: []DriveEntry{{ID: "two", Name: "moved.pdf", Type: "file"}}}
	must(store.Write(ctx, g, old, batch))
	if store.Write(ctx, g, old, batch) == nil {
		t.Fatal("stale checkpoint accepted")
	}
	if out := get(filter, 200); len(out.Data) != 1 || out.Data[0].Name != "moved.pdf" {
		t.Fatal(out)
	}
	assertFiles(g, 99)
	gen := uuid.New()
	checkpoint := bytes.Repeat([]byte("x"), 256<<10)
	must(store.Write(ctx, g, read(g), categoryBatch{Generation: gen, Checkpoint: checkpoint, Partial: true, Failure: "quota"}))
	st := read(g)
	if !st.Indexed || !st.Partial || !bytes.Equal(st.Checkpoint, checkpoint) {
		t.Fatal("resume")
	}
	if out := get(filter, 200); len(out.Data) != 1 || len(out.Metadata.Failures) != 1 || out.Metadata.Failures[0].Reason != "quota" {
		t.Fatal(out)
	}
	must(store.Write(ctx, g, st, categoryBatch{Generation: gen, Complete: true}))
	if out := get(filter, 200); len(out.Data) != 0 {
		t.Fatal("sweep failed")
	}
	assertFiles(g, 0)
	must(store.Write(ctx, g, read(g), categoryBatch{Generation: uuid.New(), Complete: true, Files: files[:2]}))
	must(store.Invalidate(ctx, g, read(g)))
	assertFiles(g, 0)
	if out := get(filter, 200); out.Metadata.Indexing || !out.Metadata.Partial || out.Metadata.Indexed != 0 || len(out.Data) != 0 || len(out.Metadata.Failures) != 1 || out.Metadata.Failures[0].Reason != "denied" {
		t.Fatal(out)
	}
	must(store.Write(ctx, g, read(g), categoryBatch{Reset: true}))
	if st := read(g); st.Indexed || st.Failure != "" || st.Generation != uuid.Nil {
		t.Fatal(st)
	}

	// Exercise the former 1,000-row cap, duplicate pages, a changed upsert,
	// and a removal followed by reinsertion of the same ID.
	large := make([]DriveEntry, 1205)
	for i := range large {
		large[i] = DriveEntry{ID: fmt.Sprint(i), Name: "image.jpg", Type: "file"}
	}
	pageBatch := categoryBatch{Generation: uuid.New(), Files: large}
	must(store.Write(ctx, g, read(g), pageBatch))
	must(store.Write(ctx, g, read(g), pageBatch))
	assertFiles(g, 1205)
	large[0].Name = "renamed.pdf"
	must(store.Write(ctx, g, read(g), pageBatch))
	must(store.Write(ctx, g, read(g), categoryBatch{Delta: true, Removed: []string{"0", "missing", "1", "1"}, Files: large[:1]}))
	assertFiles(g, 1204)
	owner := categoryOwner{user, ws}
	status, err := h.categoryStatus(ctx, owner, " "+g.ID.String()+","+local.ID.String(), "google_drive")
	must(err)
	pending := status["indexing_accounts"].([]categoryProgress)
	if status["total_accounts"] != 1 || len(pending) != 1 || pending[0].AccountID != g.ID.String() || pending[0].Files != 1204 || pending[0].More || pending[0].Queued {
		t.Fatal(status)
	}
	if out := get(filter, 200); !slices.Equal(out.Metadata.Pending, pending) {
		t.Fatal(out.Metadata.Pending)
	}
	lastUpdate, err := time.Parse(time.RFC3339Nano, pending[0].UpdatedAt)
	must(err)
	must(store.Write(ctx, g, read(g), categoryBatch{Generation: pageBatch.Generation, Checkpoint: []byte("next")}))
	status, err = h.categoryStatus(ctx, owner, g.ID.String(), "")
	must(err)
	current := status["indexing_accounts"].([]categoryProgress)[0]
	updated, err := time.Parse(time.RFC3339Nano, current.UpdatedAt)
	must(err)
	if !updated.After(lastUpdate) || current.Files != 1204 {
		t.Fatal("checkpoint-only page", current)
	}
	other := uuid.New()
	exec("INSERT INTO workspaces(id,organization_id,name,slug,created_by) VALUES($1,$2,'other','other',$3)", other, org, user)
	status, err = h.categoryStatus(ctx, categoryOwner{user, other}, g.ID.String(), "")
	must(err)
	if status["total_accounts"] != 0 || status["indexing"] != false {
		t.Fatal(status)
	}
	if _, err = h.categoryStatus(ctx, categoryOwner{uuid.New(), ws}, "", ""); err != sql.ErrNoRows {
		t.Fatal("nonmember", err)
	}
	canceled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err = h.categoryStatus(canceled, owner, "", ""); err != context.Canceled {
		t.Fatal("cancel", err)
	}
	// A status read must still succeed when all access to category_files blocks.
	func() {
		tx, err := db.Begin()
		must(err)
		defer tx.Rollback()
		_, err = tx.Exec("LOCK TABLE category_files IN ACCESS EXCLUSIVE MODE")
		must(err)
		limited, cancel := context.WithTimeout(ctx, 2*time.Second)
		defer cancel()
		m, err := h.categoryStatus(limited, owner, "", "")
		must(err)
		if m["total_accounts"] != 200 {
			t.Fatal(m)
		}
	}()
	must(store.Write(ctx, g, read(g), categoryBatch{Reset: true}))
	assertFiles(g, 0)

	// Prefix exclusion purges only this subtree, including any page already
	// published in this generation. A completed scan with gaps can still sweep.
	gen = uuid.New()
	keep := DriveEntry{Type: "file", Name: "ok.pdf", Prefix: "dir2/"}
	hidden := DriveEntry{Type: "file", Name: "hidden.pdf", Prefix: "dir/child/"}
	must(store.Write(ctx, local, read(local), categoryBatch{Generation: gen, Files: []DriveEntry{keep, hidden}}))
	must(store.Write(ctx, local, read(local), categoryBatch{Generation: gen, DropPrefix: "dir/", Excluded: true}))
	assertFiles(local, 100)
	localFilter := "documents&accounts=" + local.ID.String()
	if out := get(localFilter, 200); len(out.Data) != 2 {
		t.Fatal("prefix purge", out)
	}
	must(store.Write(ctx, local, read(local), categoryBatch{Generation: gen, Complete: true, Excluded: true}))
	if out := get(localFilter, 200); len(out.Data) != 1 || out.Data[0].Name != "ok.pdf" || out.Metadata.Indexing || out.Metadata.Indexed != 1 || !out.Metadata.Partial || len(out.Metadata.Failures) != 0 {
		t.Fatal("completed with exclusions", out)
	}

	assertFiles(local, 1)
	// An unchanged one-page refresh preserves the row version while removing stale keys.
	must(store.Write(ctx, local, read(local), categoryBatch{Generation: gen, Files: []DriveEntry{hidden}}))
	rowVersion := func() string {
		var v string
		must(db.QueryRow("SELECT xmin::text FROM category_local_files WHERE account_id=$1 AND object_key=$2", local.ID, categoryObjectKey("dir2/ok.pdf")).Scan(&v))
		return v
	}
	before := rowVersion()
	must(store.Write(ctx, local, read(local), categoryBatch{Generation: uuid.New(), Pages: 1, Complete: true, Files: []DriveEntry{keep}}))
	if rowVersion() != before || len(get(localFilter, 200).Data) != 1 {
		t.Fatal("one-page reconciliation")
	}
	assertFiles(local, 1)
	// A retry racing the original publication must not advance twice.
	old = read(local)
	done := make(chan error, 2)
	for range 2 {
		go func() {
			done <- store.Write(ctx, local, old, categoryBatch{Generation: old.Generation, Delta: true, Complete: true, Files: []DriveEntry{hidden}})
		}()
	}
	firstErr, secondErr := <-done, <-done
	if firstErr == nil {
		firstErr, secondErr = secondErr, firstErr
	}
	if firstErr != errCategoryChanged || secondErr != nil {
		t.Fatalf("concurrent publishers %v, %v", firstErr, secondErr)
	}

	assertFiles(local, 2)
	old = read(local)
	exec("UPDATE storage_accounts SET settings='{}' WHERE id=$1", local.ID)
	get("documents&cursor="+cursor, 400)
	if store.Write(ctx, local, old, batch) == nil || read(local).Indexed {
		t.Fatal("settings change")
	}
	exec("INSERT INTO storage_account_secrets(storage_account_id,credentials_encrypted,key_id) VALUES($1,repeat('a',32),'test')", local.ID)
	old = read(local)
	exec("UPDATE storage_account_secrets SET credentials_encrypted=repeat('b',32) WHERE storage_account_id=$1", local.ID)
	if read(local).Scope == old.Scope || store.Write(ctx, local, old, batch) == nil {
		t.Fatal("vault change")
	}
	exec("INSERT INTO storage_account_secrets(storage_account_id,credentials_encrypted,key_id) VALUES($1,repeat('a',32),'test')", g.ID)
	old = read(g)
	exec("UPDATE storage_account_secrets SET credentials_encrypted=repeat('b',32) WHERE storage_account_id=$1", g.ID)
	if read(g).Scope != old.Scope {
		t.Fatal("OAuth refresh reset the scan")
	}
	old = read(local)
	exec("UPDATE storage_accounts SET external_account_id='changed' WHERE id=$1", local.ID)
	if store.Write(ctx, local, old, batch) == nil {
		t.Fatal("external identity change")
	}
	local.ExternalAccountID = "changed"
	must(store.Write(ctx, local, read(local), categoryBatch{Generation: uuid.New(), Files: []DriveEntry{keep}}))
	assertFiles(local, 1)
	exec("UPDATE storage_accounts SET deleted_at=now() WHERE id=$1", local.ID)
	var exists bool
	must(db.QueryRow("SELECT EXISTS(SELECT FROM category_scans WHERE account_id=$1)", local.ID).Scan(&exists))
	if exists {
		t.Fatal("soft delete retained counter")
	}
	status, err = h.categoryStatus(ctx, owner, local.ID.String(), "")
	must(err)
	if status["total_accounts"] != 0 {
		t.Fatal(status)
	}
	if m := get("gallery", 200).Metadata; m.Total != 199 {
		t.Fatal(m)
	}
	exec("UPDATE providers SET is_active=false WHERE id=$1", pid)
	if m := get("gallery", 200).Metadata; m.Total != 1 {
		t.Fatal(m)
	}
	exec("DELETE FROM organization_members WHERE organization_id=$1", org)
	get("gallery", 403)
	if _, err = h.categoryStatus(ctx, owner, "", ""); err != sql.ErrNoRows {
		t.Fatal("revocation", err)
	}
}
