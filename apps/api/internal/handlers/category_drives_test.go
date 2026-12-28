package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

type googleScanFixture struct {
	scanProvider
	listDrives func(string) ([]connectors.GoogleDriveSource, string, error)
	drive      func(string, string, string, bool) (connectors.GoogleCategoryPage, error)
}

func (p *googleScanFixture) CategoryDrives(_ context.Context, token string) ([]connectors.GoogleDriveSource, string, error) {
	return p.listDrives(token)
}
func (p *googleScanFixture) CategoryDrive(_ context.Context, id, token, mark string, delta bool) (connectors.GoogleCategoryPage, error) {
	return p.drive(id, token, mark, delta)
}

func TestCategoryDrivesPostgres(t *testing.T) {
	f := setupScale(t)
	f.app.DB = f.db
	h := s3GatewayHandler{app: f.app}
	f.api.Get("/:wsId", h.DriveCategories)
	f.api.Get("/:wsId/status", h.DriveCategoryStatus)
	f.api.Post("/:wsId/control", h.DriveCategoryControl)
	ctx := t.Context()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	pg := postgresCategories{f.db}
	add := func(name, settings string) accountWithProvider {
		id := uuid.New()
		f.exec(`INSERT INTO storage_accounts(id,organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,status,settings)
 SELECT $1,$2,$3,id,$4,$5,$5,'active',$6 FROM providers WHERE slug='google_drive'`, id, f.org, f.ws, f.uid, name, settings)
		t.Cleanup(func() { f.exec("DELETE FROM storage_accounts WHERE id=$1", id) })
		list, err := pg.Accounts(ctx)
		must(err)
		for _, a := range list {
			if a.ID == id {
				return a.accountWithProvider
			}
		}
		t.Fatal("missing account")
		return accountWithProvider{}
	}
	a := add("member", "{}")
	b := add("individual", "{}")
	// The individual share must lose even when it sorts first.
	if a.ID.String() < b.ID.String() {
		a, b = b, a
	}
	custom := add("custom", `{"root_folder_id":"scoped"}`)
	type meta struct {
		Accounts []syncAccount
		Sources  []categorySourceProgress
		Next     string `json:"next_cursor"`
		Indexing bool
	}
	type response struct {
		Data     []categoryEntry
		Metadata meta
	}
	get := func(path string, status int) response {
		t.Helper()
		res, err := f.api.Test(httptest.NewRequest("GET", "/"+f.ws.String()+path, nil))
		must(err)
		defer res.Body.Close()
		var out response
		target := any(&out)
		if len(path) > 0 && path[0] == '/' {
			target = &out.Metadata
		}
		must(json.NewDecoder(res.Body).Decode(target))
		if res.StatusCode != status {
			t.Fatalf("%s status %d want %d", path, res.StatusCode, status)
		}
		return out
	}
	item := func(id, src, drive string) connectors.MetadataItem {
		return connectors.MetadataItem{Object: connectors.Object{ID: id}, Source: src, DriveID: drive, Name: id + ".pdf", Unlinked: src != "my_drive"}
	}
	page := func(mark string, items ...connectors.MetadataItem) connectors.GoogleCategoryPage {
		return connectors.GoogleCategoryPage{Watermark: mark, MetadataPage: connectors.MetadataPage{Items: items}}
	}
	p := &googleScanFixture{}
	step := func(acc accountWithProvider) (time.Duration, error) {
		// Recreate the scanner every page to exercise durable continuation.
		scanner := categoryScanner{store: pg, connect: func(context.Context, accountWithProvider) (connectors.Connector, error) { return p, nil }}
		return scanner.step(ctx, acc, &categorySample{})
	}
	drain := func(acc accountWithProvider) {
		t.Helper()
		for range 16 {
			delay, err := step(acc)
			must(err)
			if delay > 0 {
				return
			}
		}
		t.Fatal("scheduler did not go idle")
	}
	p.google = func(_, _ string, delta bool) (connectors.GoogleCategoryPage, error) {
		if delta {
			return page("custom"), nil
		}
		return page("custom", item("ok", "my_drive", ""), item("escape", "unlinked", "")), nil
	}
	drain(custom) // nil drive callbacks would panic
	if got := get("?category=pdf&accounts="+custom.ID.String(), 200); len(got.Data) != 1 || got.Data[0].ID != "ok" || len(got.Metadata.Sources) != 1 {
		t.Fatal(got)
	}
	discovered := false
	p.listDrives = func(token string) ([]connectors.GoogleDriveSource, string, error) {
		if token == "" {
			return []connectors.GoogleDriveSource{{ID: "x", Name: "X"}}, "next", nil
		}
		if token != "next" {
			t.Fatal(token)
		}
		discovered = true
		return []connectors.GoogleDriveSource{{ID: "y", Name: "Y"}, {ID: "z", Name: "Empty"}}, "", nil
	}
	p.google = func(_, mark string, delta bool) (connectors.GoogleCategoryPage, error) {
		if !discovered {
			t.Fatal("user before discovery")
		}
		if delta {
			if mark != "user" {
				t.Fatal(mark)
			}
			q := page("user2")
			q.Removed = []string{"same"}
			return q, nil
		}
		return page("user", item("mine", "my_drive", ""), item("loose", "unlinked", ""), item("external", "shared_with_me", ""), item("same", "shared_with_me", "x")), nil
	}
	p.drive = func(id, token, mark string, delta bool) (connectors.GoogleCategoryPage, error) {
		if !discovered {
			t.Fatal("drive before discovery")
		}
		if delta {
			if mark != id {
				t.Fatal(mark)
			}
			return page(id + "2"), nil
		}
		if id == "z" {
			return page(id), nil
		}
		if id == "y" {
			return page(id, item("sibling", "shared_drive", id)), nil
		}
		if token == "" {
			q := page(id, item("same", "shared_drive", id))
			q.Next = "more"
			return q, nil
		}
		if token != "more" || mark != id {
			t.Fatal(token, mark)
		}
		q := page(id)
		for i := range 104 {
			q.Items = append(q.Items, item(fmt.Sprint(i), "shared_drive", id))
		}
		return q, nil
	}
	drain(a)
	f.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1", f.org)
	control := func(action string) {
		t.Helper()
		req := httptest.NewRequest("POST", "/"+f.ws.String()+"/control", strings.NewReader(`{"account_id":"`+a.ID.String()+`","action":"`+action+`"}`))
		req.Header.Set("Content-Type", "application/json")
		res, err := f.api.Test(req)
		must(err)
		defer res.Body.Close()
		if res.StatusCode != 200 {
			t.Fatal(action, res.StatusCode)
		}
	}
	control("reindex")
	var rebuilt int
	must(f.db.QueryRow(`SELECT count(*) FROM category_drive_scans WHERE account_id=$1 AND requested AND NOT indexed AND checkpoint IS NULL AND page_token='' AND next_at<=now()`, a.ID).Scan(&rebuilt))
	if rebuilt != 4 || len(get("?category=pdf&accounts="+a.ID.String(), 200).Data) != 100 {
		t.Fatal("incomplete reset or premature sweep", rebuilt)
	}
	discovered = false
	drain(a)
	p.listDrives = func(string) ([]connectors.GoogleDriveSource, string, error) { return nil, "", connectors.ErrDenied }
	p.google = func(_, mark string, delta bool) (connectors.GoogleCategoryPage, error) {
		if delta {
			return page("b2"), nil
		}
		q := page("b", item("same", "shared_with_me", "x"), item("mine", "shared_with_me", ""))
		for i := range 104 {
			q.Items = append(q.Items, item(fmt.Sprint(i), "shared_with_me", "x"))
		}
		return q, nil
	}
	drain(b)
	// The same denial on a later discovery must leave indexed user files intact.
	f.exec("UPDATE category_drive_scans SET next_at=now() WHERE account_id=$1 AND drive_id=''", b.ID)
	if _, err := step(b); err != nil {
		t.Fatal(err)
	}
	if got := get("?category=pdf&q=mine&accounts="+b.ID.String(), 200); len(got.Data) != 1 || got.Data[0].Source != "shared_with_me" {
		t.Fatal(got)
	}
	for _, path := range []string{"?source=bad", "?drive_id=x", "?category=pdf&drive_id=x", "?source=shared_drive&drive_id=../bad", "/status?drive_id=x", "?category="} {
		get(path, 400)
	}
	first := get("?category=pdf", 200)
	if len(first.Data) != 100 || first.Metadata.Next == "" || first.Metadata.Indexing {
		t.Fatal(len(first.Data), first.Metadata)
	}
	seen := map[string]bool{}
	for _, e := range append(first.Data, get("?category=pdf&cursor="+first.Metadata.Next, 200).Data...) {
		if seen[e.ID] || e.AccountID == b.ID.String() {
			t.Fatal("duplicate/wrong winner", e)
		}
		if e.Source != "my_drive" && (!e.ReadOnly || e.Prefix != "") {
			t.Fatal(e)
		}
		seen[e.ID] = true
	}
	if len(seen) != 110 {
		t.Fatal(len(seen))
	}
	drive := "?source=shared_drive&drive_id=x"
	out := get(drive, 200)
	if len(out.Data) != 100 || out.Data[0].DriveName != "X" || out.Metadata.Next == "" {
		t.Fatal(len(out.Data), out.Metadata)
	}
	get("?source=shared_drive&drive_id=y&cursor="+out.Metadata.Next, 400)
	get("?source=shared_with_me&cursor="+out.Metadata.Next, 400)
	if len(get(drive+"&accounts="+b.ID.String(), 200).Data) != 0 || len(get("?source=shared_with_me&accounts="+b.ID.String(), 200).Data) != 100 {
		t.Fatal("account isolation")
	}
	if len(get("?source=unlinked", 200).Data) != 1 {
		t.Fatal("unlinked")
	}
	for _, path := range []string{"?source=shared_drive", "/status?source=shared_drive"} {
		status := get(path+"&accounts="+a.ID.String(), 200).Metadata
		if len(status.Sources) != 6 || status.Indexing {
			t.Fatal(status)
		}
		for _, s := range status.Sources {
			want := map[string]int{"x": 105, "y": 1, "z": 0, "": 1}[s.DriveID]
			if s.Files != want || !s.Indexed || s.Indexing || s.AccountID != a.ID.String() {
				t.Fatal(s)
			}
		}
	}
	count := func(table string, acc accountWithProvider, want int) {
		t.Helper()
		var n int
		must(f.db.QueryRow("SELECT count(*) FROM "+table+" WHERE account_id=$1", acc.ID).Scan(&n))
		if n != want {
			t.Fatalf("%s got %d want %d", table, n, want)
		}
	}
	count("category_watch_sources", custom, 0)
	count("category_watch_sources", a, 4)
	wake := func() {
		for range 2 {
			f.exec("INSERT INTO category_watch_wakes VALUES($1,'x') ON CONFLICT DO NOTHING", a.ID)
		}
		count("category_watch_wakes", a, 1)
		_, err := pg.Accounts(ctx)
		must(err)
		count("category_watch_wakes", a, 0)
	}
	control("pause")
	wake()
	if delay, err := step(a); err != nil || delay <= 0 {
		t.Fatal("paused wake", delay, err)
	}
	control("resume")
	// Resume made every stream due, including discovery. Isolate the
	// target drive for the existing delta and quota scenarios.
	f.exec("UPDATE category_scans SET next_at=now()+interval '1 minute' WHERE account_id=$1", a.ID)
	f.exec("UPDATE category_drive_scans SET next_at=now()+interval '1 minute' WHERE account_id=$1 AND drive_id<>'x'", a.ID)
	failure := connectors.ErrGoogleQuota
	p.drive = func(id, token, mark string, delta bool) (connectors.GoogleCategoryPage, error) {
		if id != "x" || !delta || mark != "x2" {
			t.Fatal(id, mark, delta)
		}
		return page(""), failure
	}
	delay, err := step(a)
	if !errors.Is(err, failure) || delay < 59*time.Second {
		t.Fatal(delay, err)
	}
	count("category_files", a, 109)
	count("category_watch_sources", a, 4)
	wake()
	control("retry")
	delay, err = step(a)
	must(err)
	if delay < 50*time.Second {
		t.Fatal("wake bypassed quota", delay)
	}
	f.exec("UPDATE category_scans SET next_at=now()+interval '1 minute' WHERE account_id=$1", a.ID)
	f.exec("UPDATE category_drive_scans SET next_at=now()+interval '1 minute' WHERE account_id=$1 AND drive_id<>'x'", a.ID)
	for _, failure = range []error{context.DeadlineExceeded, errors.New("5xx"), connectors.ErrCategoryCursor} {
		f.exec("UPDATE category_drive_scans SET next_at=now() WHERE account_id=$1 AND drive_id='x'", a.ID)
		_, err = step(a)
		must(err)
		count("category_files", a, 109)
	}
	p.drive = func(id, token, mark string, delta bool) (connectors.GoogleCategoryPage, error) {
		if id != "x" || delta || mark != "" {
			t.Fatal("expected fresh generation")
		}
		return page("fresh", item("same", "shared_drive", "x")), nil
	}
	_, err = step(a)
	must(err)
	count("category_files", a, 5)
	p.drive = func(string, string, string, bool) (connectors.GoogleCategoryPage, error) {
		return page(""), connectors.ErrDenied
	}
	_, err = step(a)
	must(err)
	count("category_files", a, 4)
	if len(get(drive, 200).Data) != 0 || len(get("?source=shared_drive&drive_id=y", 200).Data) != 1 {
		t.Fatal("drive revoke scope")
	}
	count("category_files", b, 106)
	// The user event may arrive before the old drive's removal.
	p.google = func(_, mark string, delta bool) (connectors.GoogleCategoryPage, error) {
		if !delta || mark != "user2" {
			t.Fatal("user checkpoint restarted", mark)
		}
		return page("moved", item("sibling", "my_drive", "")), nil
	}
	f.exec("UPDATE category_scans SET next_at=now() WHERE account_id=$1", a.ID)
	_, err = step(a)
	must(err)
	p.drive = func(id, _, mark string, delta bool) (connectors.GoogleCategoryPage, error) {
		if id != "y" || !delta {
			t.Fatal(id, delta)
		}
		q := page("after")
		q.Removed = []string{"sibling"}
		return q, nil
	}
	f.exec("UPDATE category_drive_scans SET next_at=now() WHERE account_id=$1 AND drive_id='y'", a.ID)
	_, err = step(a)
	must(err)
	if got := get("?source=my_drive&q=sibling", 200); len(got.Data) != 1 || got.Data[0].ReadOnly {
		t.Fatal("lost moved file", got)
	}
	if got := get("/status?accounts="+a.ID.String(), 200); len(got.Metadata.Sources) != 5 {
		t.Fatal(got.Metadata)
	} else {
		for _, s := range got.Metadata.Sources {
			if s.Source == "my_drive" && s.Files != 2 || s.DriveID == "y" && s.Files != 0 {
				t.Fatal(s)
			}
		}
	}
	monitor := func() meta {
		t.Helper()
		m := get("/status?monitor=1&accounts="+a.ID.String(), 200).Metadata
		if len(m.Accounts) != 1 || m.Accounts[0].Status != "warning" || m.Accounts[0].Failure != "denied" {
			t.Fatal(m)
		}
		for _, src := range m.Sources {
			if src.DriveID == "x" || src.DriveName == "X" {
				t.Fatal("revoked metadata", src)
			}
		}
		return m
	}
	monitor()
	control("reindex")
	p.google = func(string, string, bool) (connectors.GoogleCategoryPage, error) { return page("new"), nil }
	drain(a) // drives.list is still denied. User listing can finish.
	blocked := monitor()
	if blocked.Indexing {
		t.Fatal("blocked shared drives must not spin", blocked)
	}
	for _, src := range blocked.Sources {
		if src.Source == "shared_drive" && (src.Indexing || src.Failure != "denied") {
			t.Fatal(src)
		}
	}
	// Restore discovery so the next drive page can revoke the entire account.
	f.exec("UPDATE category_drive_scans SET indexed=true,failure='' WHERE account_id=$1 AND drive_id=''", a.ID)
	f.exec("UPDATE category_drive_scans SET next_at=now()-interval '1h' WHERE account_id=$1 AND drive_id='y'", a.ID)
	p.drive = func(string, string, string, bool) (connectors.GoogleCategoryPage, error) {
		return page(""), connectors.ErrGoogleAccountDenied
	}
	_, err = step(a)
	if !errors.Is(err, connectors.ErrDenied) {
		t.Fatal(err)
	}
	count("category_files", a, 0)
	count("category_watch_sources", a, 0)
	f.exec("INSERT INTO category_watch_wakes VALUES($1,'')", b.ID)
	f.exec(`UPDATE storage_accounts SET settings='{"root_folder_id":"new"}' WHERE id=$1`, b.ID)
	for _, table := range []string{"category_files", "category_watch_sources", "category_drive_scans", "category_watch_wakes", "category_source_counts"} {
		count(table, b, 0)
	}
}
