package handlers

import (
	"slices"
	"strings"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func TestPoolFolderInput(t *testing.T) {
	for in, want := range map[string]string{
		"abc_-1": "abc_-1", " abc ": "abc",
		"https://drive.google.com/drive/folders/abc?resourcekey=x": "abc",
		"https://drive.google.com/open?id=abc":                     "abc",
		"root":                                                     "", "": "", "a'b": "", "https://evil.test/drive/folders/abc": "",
		"http://drive.google.com/drive/folders/abc": "", "https://drive.google.com/drive/folders/root": "", "https://drive.google.com/drive/folders/": "",
	} {
		if got, err := parsePoolFolder(in); got != want || (err == nil) != (want != "") {
			t.Errorf("%q: %q %v", in, got, err)
		}
	}
}

func TestPoolConfigPostgres(t *testing.T) {
	f := setupPools(t)
	body := func(owner uuid.UUID, members ...uuid.UUID) fiber.Map {
		return fiber.Map{"name": "Team", "folder": "root1", "owner_account_id": owner, "member_account_ids": members}
	}
	foreign := f.account(f.other, "editor", known(1, 1))
	f.call("POST", "", body(f.editor), 422, nil)
	f.call("POST", "", body(f.owner, f.solo), 422, nil)
	f.call("POST", "", body(f.owner, foreign), 404, nil)
	f.call("POST", "", body(f.owner, f.editor, f.alias), 409, nil)
	f.call("POST", "", body(uuid.Nil), 400, nil)
	f.drive.files["root1"].access = map[string]string{"editor": "reader"}
	f.call("POST", "", body(f.owner, f.editor), 422, nil)
	f.drive.files["root1"].access = map[string]string{"editor": "writer"}

	var found struct {
		Folder   string `json:"folder_name"`
		Accounts []poolDiscovery
	}
	f.call("GET", "/discover?folder=root1", nil, 200, &found)
	owners, members, aliases := 0, 0, 0
	for _, a := range found.Accounts {
		if a.EligibleOwner {
			owners++
		}
		if a.EligibleMember {
			members++
		}
		if a.DuplicateOf != nil {
			aliases++
		}
		if a.AccountID == foreign || a.AccountID == f.solo && (a.Status != "missing" || a.Total != nil) {
			t.Fatal("leaked account", a)
		}
	}
	if found.Folder != "Shared" || len(found.Accounts) != 4 || owners != 1 || members != 2 || aliases != 1 {
		t.Fatalf("discover %+v", found)
	}
	f.call("GET", "/discover?folder=root", nil, 400, nil)
	f.call("GET", "/folders?account_id="+f.owner.String(), nil, 200, nil)
	f.call("GET", "/folders?account_id="+f.owner.String()+"&page_token=expired", nil, 409, nil)
	f.call("GET", "/folders?account_id="+foreign.String(), nil, 404, nil)

	pool := f.create(f.editor)
	id := "/" + pool.ID.String()
	if pool.Name != "Team" || pool.Health != "healthy" || *pool.Capacity.Total != 300 || *pool.Capacity.Free != 130 || pool.OwnerAccountID != f.owner || len(pool.Members) != 2 {
		t.Fatalf("create %+v", pool)
	}
	f.call("POST", "", body(f.owner), 409, nil)
	f.call("PATCH", id, fiber.Map{"member_account_ids": []uuid.UUID{f.editor, f.alias}}, 409, nil)
	f.call("PATCH", id, fiber.Map{}, 400, nil)

	// Unknown or organization storage is null and never part of the total.
	f.drive.users[f.editor].q = connectors.PoolQuota{Organization: true}
	f.call("POST", id+"/refresh", nil, 200, &pool)
	if *pool.Capacity.Total != 100 || pool.Capacity.Unknown != 1 || pool.Health != "healthy" {
		t.Fatalf("unknown quota %+v", pool.Capacity)
	}
	f.call("PATCH", id, fiber.Map{"name": "Renamed", "member_account_ids": []uuid.UUID{}}, 200, &pool)
	if pool.Name != "Renamed" || len(pool.Members) != 1 {
		t.Fatalf("update %+v", pool)
	}

	// Every route: member, outsider and other workspace.
	routes := [][2]string{{"GET", ""}, {"POST", ""}, {"GET", "/folders"}, {"GET", "/discover"}, {"GET", "/history"}, {"GET", id}, {"PATCH", id}, {"DELETE", id}, {"POST", id + "/refresh"}, {"GET", id + "/files"}}
	for _, r := range routes {
		f.call(r[0], r[1]+"?outsider", nil, 403, nil)
	}
	f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
	for _, r := range routes {
		f.call(r[0], r[1], nil, 403, nil)
	}
	f.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1", f.org)
	for _, r := range [][2]string{{"GET", id}, {"DELETE", id}, {"POST", id + "/refresh"}, {"GET", id + "/files"}} {
		f.callIn(f.other, r[0], r[1], nil, 404, nil)
	}
	f.callIn(f.other, "PATCH", id, fiber.Map{"name": "x"}, 404, nil)
	var other []poolView
	if f.callIn(f.other, "GET", "", nil, 200, &other); len(other) != 0 {
		t.Fatal("cross-workspace list")
	}

	f.exec(`INSERT INTO storage_pool_uploads(pool_id,user_id,idempotency_key,request_hash,folder_id,name,size,mime_type) VALUES($1,$2,$2,'x','root1','n',1,'t')`, pool.ID, f.uid)
	f.call("DELETE", id, nil, 409, nil)
	f.exec(`UPDATE storage_pool_uploads SET updated_at=now()-interval '30 days',lease_until=now()+interval '1 minute' WHERE pool_id=$1`, pool.ID)
	f.call("DELETE", id, nil, 409, nil)
	f.exec(`UPDATE storage_pool_uploads SET lease_until=now()-interval '1 minute' WHERE pool_id=$1`, pool.ID)
	f.call("DELETE", id, nil, 200, nil)
	f.call("GET", id, nil, 404, nil)
	var history []struct {
		Action string
		Pool   string `json:"pool_name"`
		Actor  string `json:"actor_name"`
	}
	f.call("GET", "/history?pool_id="+pool.ID.String(), nil, 200, &history)
	var actions []string
	for _, e := range history {
		actions = append(actions, e.Action)
	}
	if got := strings.Join(actions, " "); got != "deleted upload_failed member_removed updated member_added member_added created" || history[0].Pool != "Renamed" || history[0].Actor != "Test" {
		t.Fatal(got, history)
	}
	if f.callIn(f.other, "GET", "/history", nil, 200, &history); len(history) != 0 {
		t.Fatal("cross-workspace history")
	}
}

func TestPoolFilesPostgres(t *testing.T) {
	f := setupPools(t)
	pool := f.create(f.editor)
	page := f.files(pool.ID, "")
	if page.ids() != "sub,a,b,private" || page.Metadata.Total != 4 || page.Metadata.Partial || len(page.Data[1].Accounts) != 2 || len(page.Data[3].Accounts) != 1 {
		t.Fatalf("root %+v", page)
	}
	if page.Data[2].Owner.Email != "editor@example.invalid" {
		t.Fatal("owner address lost", page.Data[2])
	}
	if p := f.files(pool.ID, "?limit=1&offset=1"); p.ids() != "a" || p.Metadata.Total != 4 {
		t.Fatalf("page %+v", p)
	}
	if p := f.files(pool.ID, "?folder_id=deep"); len(p.Metadata.Breadcrumbs) != 3 || p.Metadata.Breadcrumbs[1].Name != "Sub" {
		t.Fatalf("breadcrumbs %+v", p)
	}
	path := "/" + pool.ID.String() + "/files"
	f.call("GET", path+"?folder_id=outside", nil, 404, nil)
	f.call("GET", path+"?offset=-1", nil, 400, nil)
	f.drive.files["sub"].parent = "outside" // moved out, although still indexed
	f.call("GET", path+"?folder_id=deep", nil, 404, nil)
	f.drive.files["sub"].parent = "deep" // cycle, read once per folder and account
	f.drive.lists = 0
	if f.call("GET", path+"?folder_id=deep", nil, 404, nil); f.drive.lists != 4 {
		t.Fatal("cycle followed", f.drive.lists)
	}
	f.drive.files["sub"].parent = "root1"

	// A temporary failure hides the account's entries without an event storm.
	f.drive.users[f.owner].err = connectors.ErrGoogleQuota
	for range 2 {
		if p := f.files(pool.ID, ""); p.ids() != "sub,a,b" || !p.Metadata.Partial {
			t.Fatalf("quota %+v", p)
		}
	}
	f.drive.files["sub"].access = nil
	f.call("GET", path+"?folder_id=sub", nil, 429, nil)
	f.drive.files["sub"].access = map[string]string{"editor": "writer"}
	f.drive.users[f.editor].err = connectors.ErrPoolUnavailable
	if p := f.files(pool.ID, ""); p.Metadata.Total != 0 || !p.Metadata.Partial {
		t.Fatalf("outage %+v", p)
	}
	f.call("GET", path+"?folder_id=sub", nil, 502, nil)
	f.drive.users[f.owner].err, f.drive.users[f.editor].err = nil, nil
	if p := f.files(pool.ID, ""); p.Metadata.Total != 4 {
		t.Fatalf("recovery %+v", p)
	}

	// Google revokes the owner's private file and the editor's membership.
	f.drive.files["root1"].access = nil
	if p := f.files(pool.ID, "?offset=1"); p.Metadata.Total != 4 || slices.Contains(p.Data[0].Accounts, f.editor) {
		t.Fatalf("revoked account still listed %+v", p)
	}
	var n int
	if err := f.db.QueryRow("SELECT count(*) FROM storage_pool_access WHERE pool_id=$1 AND account_id=$2", pool.ID, f.editor).Scan(&n); err != nil || n != 0 {
		t.Fatal("stored access after revoke", n, err)
	}
	f.drive.files["root1"].access = map[string]string{"editor": "writer"}
	f.files(pool.ID, "")
	// Disconnect: soft delete does not cascade.
	f.exec("UPDATE storage_accounts SET deleted_at=now() WHERE id=$1", f.owner)
	if p := f.files(pool.ID, "?offset=0"); p.ids() != "sub,a,b" || !p.Metadata.Partial {
		t.Fatalf("disconnect %+v", p)
	}
	var history []struct{ Action, Reason string }
	f.call("GET", "/history", nil, 200, &history)
	quota := 0
	for _, e := range history {
		if e.Action == "health_changed" && e.Reason == "quota" {
			quota++
		}
	}
	if quota != 1 {
		t.Fatal("health history", history)
	}
}

func TestPoolRacesPostgres(t *testing.T) {
	f := setupPools(t)
	pool := f.create(f.editor)
	path := "/" + pool.ID.String()
	during := func(query string, args ...any) {
		done := false
		f.drive.hook = func(account uuid.UUID, _ string) {
			f.drive.mu.Lock()
			defer f.drive.mu.Unlock()
			if account == f.owner && !done {
				done = true
				f.exec(query, args...)
			}
		}
	}
	during("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
	f.call("GET", path+"/files", nil, 403, nil)
	f.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1", f.org)
	during("UPDATE storage_accounts SET status='revoked' WHERE id=$1", f.editor)
	f.call("GET", path+"/files", nil, 409, nil)
	f.exec("UPDATE storage_accounts SET status='active' WHERE id=$1", f.editor)
	during("DELETE FROM storage_pool_members WHERE account_id=$1", f.editor)
	if p := f.files(pool.ID, ""); slices.ContainsFunc(p.Data[0].Accounts, func(id uuid.UUID) bool { return id == f.editor }) {
		t.Fatal("removed member published access")
	}
	f.drive.hook = nil
	f.call("PATCH", path, fiber.Map{"member_account_ids": []uuid.UUID{f.editor}}, 200, nil)
	// A scan that started later has already published.
	f.files(pool.ID, "")
	f.exec("UPDATE storage_pool_folders SET scanned_at=now()+interval '1 hour' WHERE pool_id=$1", pool.ID)
	f.exec("DELETE FROM storage_pool_access WHERE pool_id=$1", pool.ID)
	if p := f.files(pool.ID, ""); p.Metadata.Total != 0 {
		t.Fatal("older scan overwrote a newer one")
	}
	// The account now signs in as somebody else.
	f.drive.users[f.editor].id = "solo"
	f.drive.files["root1"].access["solo"] = "writer"
	var p poolView
	f.call("POST", path+"/refresh", nil, 200, &p)
	if p.Members[1].Status != "identity_changed" || p.Members[1].Total != nil || p.Health != "degraded" {
		t.Fatalf("identity %+v", p)
	}
}

func TestPoolCandidatesPostgres(t *testing.T) {
	f := setupPools(t)
	pool := f.create(f.editor)
	get := func(folder string) []poolCandidate {
		t.Helper()
		target, list, err := f.h.candidates(t.Context(), f.ws, f.uid, pool.ID, folder)
		if err != nil || target.RootFolderID != "root1" {
			t.Fatal(target, err)
		}
		return list
	}
	if l := get(""); len(l) != 2 || l[0].Account.ID != f.editor || l[1].Free != 40 {
		t.Fatalf("order %+v", l)
	}
	f.drive.files["sub"].access = map[string]string{"editor": "reader"}
	if l := get("sub"); len(l) != 1 || l[0].Account.ID != f.owner {
		t.Fatalf("subfolder %+v", l)
	}
	if _, _, err := f.h.candidates(t.Context(), f.ws, f.uid, pool.ID, "outside"); !isNotFound(err) {
		t.Fatal(err)
	}
	f.drive.users[f.editor].q = connectors.PoolQuota{}
	l := get("")
	if len(l) != 2 || l[1].LimitKnown || l[1].Account.ID != f.editor {
		t.Fatalf("unknown last %+v", l)
	}
	f.drive.users[f.owner].q = known(100, 0)
	if l := get(""); len(l) != 2 || !l[0].LimitKnown || l[0].Free != 0 {
		t.Fatalf("full account %+v", l)
	}

	fence := func(epoch uuid.UUID) error {
		tx, err := f.db.Begin()
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback()
		return poolFence(t.Context(), tx, f.ws, f.uid, pool.ID, f.editor, epoch)
	}
	if err := fence(l[1].Epoch); err != nil {
		t.Fatal(err)
	}
	if err := fence(uuid.New()); err != errPoolChanged {
		t.Fatal(err)
	}
	f.exec("DELETE FROM storage_pool_members WHERE account_id=$1", f.editor)
	if err := fence(l[1].Epoch); err != errPoolChanged {
		t.Fatal(err)
	}
	f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
	if _, _, err := f.h.candidates(t.Context(), f.ws, f.uid, pool.ID, ""); err == nil || !strings.Contains(err.Error(), "forbidden") {
		t.Fatal(err)
	}

	size := int64(3)
	if err := recordPoolEvent(t.Context(), f.db, poolEvent{Workspace: f.ws, Pool: pool.ID, Action: "upload_completed", FileID: "id", FileName: "n", Size: &size}); err != nil {
		t.Fatal(err)
	}
	if err := recordPoolEvent(t.Context(), f.db, poolEvent{Workspace: f.ws, Pool: pool.ID, Action: "upload_failed", Reason: "https://secret"}); err == nil {
		t.Fatal("raw provider text stored")
	}
}
