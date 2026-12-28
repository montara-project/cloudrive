package handlers

import (
	"sync"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func (f *cleanupFixture) want(name, got, want string) {
	f.t.Helper()
	if got != want {
		f.t.Fatalf("%s: got %q want %q", name, got, want)
	}
}

func TestCleanupLists(t *testing.T) {
	f := setupCleanup(t)
	if meta := f.call("GET", "/items?category=large", nil, 200, nil); meta["partial"] != true {
		t.Fatal("an unscanned workspace must be reported as partial")
	}
	f.scan()
	f.want("large", f.ids("large"), "big")
	f.want("small minimum", f.ids("large&min_bytes=1000"), "big,copyA,copyB,copyC,sameName")
	f.want("old", f.ids("old"), "big")
	f.want("orphaned", f.ids("orphaned"), "orphan")
	f.want("trash", f.ids("trash"), "bin,bindir,inbin")
	// "sub" holds a file of another owner, which only the live check sees.
	f.want("empty", f.ids("empty"), "void")
	f.want("shortcut", f.ids("shortcut"), "dead")
	trash := f.list("trash")
	if a := trash["inbin"]; len(a.Actions) != 0 || a.Reason != "inside_trashed_folder" {
		t.Fatal(a)
	}
	if a := trash["bindir"]; len(a.Actions) != 1 || a.Actions[0] != "restore" {
		t.Fatal(a)
	}
	if big := f.list("large")["big"]; big.Key == nil || *big.Key != "Docs/big.iso" || *big.Size != 500<<20 {
		t.Fatal(big)
	}
	if f.list("orphaned")["orphan"].Key != nil {
		t.Fatal("an orphan has no path")
	}
	var groups []cleanupGroup
	f.call("GET", "/duplicates", nil, 200, &groups)
	// Equal names with different content are not duplicates. The shared copy stays.
	if len(groups) != 1 || groups[0].Count != 3 || groups[0].Reclaim != 2000 || groups[0].Keep.FileID != "copyC" || len(groups[0].Items) != 3 || groups[0].Items[0].FileID != "copyC" {
		t.Fatalf("%+v", groups)
	}
	var folders []cleanupFolder
	meta := f.call("GET", "/folders?account_id="+f.one.String(), nil, 200, &folders)
	if len(folders) != 1 || folders[0].Size != 500<<20+1000 || folders[0].Files != 4 || folders[0].Folders != 2 || meta["direct"].(map[string]any)["size"] != 1000.0 {
		t.Fatal(folders, meta)
	}
	f.call("GET", "/folders?parent=docs&account_id="+f.one.String(), nil, 200, &folders)
	if len(folders) != 2 || *folders[0].Key != "Docs/Sub" {
		t.Fatal(folders)
	}
	var sum struct {
		Accounts   []cleanupSummaryView
		Duplicates struct{ Groups, Count, Bytes int64 }
	}
	f.call("GET", "/summary", nil, 200, &sum)
	for _, a := range sum.Accounts {
		if a.AccountID == f.one && (a.Trash != cleanupCount{3, 340} || a.Large != cleanupCount{1, 500 << 20} || a.Orphaned.Bytes != 50) {
			t.Fatalf("%+v", a)
		}
	}
	if sum.Duplicates.Groups != 1 || sum.Duplicates.Count != 2 || sum.Duplicates.Bytes != 2000 {
		t.Fatal(sum.Duplicates)
	}

	// Files removed at Google leave the lists after the next scan, and a
	// changed account configuration hides everything until it is rescanned.
	delete(f.drive.files, "orphan")
	f.scan()
	f.want("rescan", f.ids("orphaned"), "")
	f.exec(`UPDATE storage_accounts SET settings='{"root_folder_id":"docs"}' WHERE id=$1`, f.one)
	f.app.AccountsChanged()
	f.want("reconfigured", f.ids("large"), "")
	f.scan()
	// Only files below the configured root folder are listed.
	f.want("root folder", f.ids("large&min_bytes=1&account_id="+f.one.String()), "big,copyB")
	f.want("root path", *f.list("large")["big"].Key, "big.iso")
}

func TestCleanupActions(t *testing.T) {
	f := setupCleanup(t)
	f.scan()
	d := f.drive
	big := f.list("large")["big"]
	check := func(name string, r cleanupResult, code, wrote string) {
		t.Helper()
		if r.Code != code || r.OK != (code == "") || r.OK == (r.Error != "") {
			t.Fatalf("%s: %+v", name, r)
		}
		f.want(name, d.wrote(), wrote)
	}

	// Anything that changed since the review is refused, and shown again.
	d.files["big"].name = "renamed.iso"
	r := f.act("trash", "large", big, nil)
	check("changed", r, "changed", "")
	if r.Item == nil || r.Item.Name != "renamed.iso" {
		t.Fatal(r.Item)
	}
	big = *r.Item
	d.files["big"].denied = true
	check("denied", f.act("trash", "large", big, nil), "denied", "")
	d.files["big"].denied = false
	d.files["big"].owner, d.files["big"].shared = "two", true
	check("not owned", f.act("trash", "large", big, nil), "denied", "")
	d.files["big"].owner, d.files["big"].shared = "one", false

	r = f.act("trash", "large", big, nil)
	check("trash", r, "", "trash big")
	check("restore", f.act("restore", "trash", *r.Item, nil), "", "restore big")

	// A write that worked but lost its answer is read back, not guessed.
	d.lose = true
	r = f.act("trash", "large", f.list("large")["big"], nil)
	check("lost answer", r, "", "trash big")
	d.lose = false
	d.fail = func(method, id string) int {
		if method == "PATCH" {
			return 500
		}
		return 0
	}
	check("failed write", f.act("restore", "trash", *r.Item, nil), "unverified", "")
	d.fail = nil

	void := f.list("empty")["void"]
	sub := f.list("large") // no folders here
	if _, ok := sub["sub"]; ok {
		t.Fatal("folders are not large files")
	}
	d.files["late"] = &cleanupDriveFile{owner: "two", name: "late", mime: "text/plain", parent: "void", shared: true}
	check("filled folder", f.act("trash", "empty", void, nil), "not_empty", "")
	delete(d.files, "late")
	f.exec("INSERT INTO storage_pools(workspace_id,name,folder_id,folder_name) VALUES($1,'p','void','p')", f.ws)
	check("pool folder", f.act("trash", "empty", void, nil), "in_pool", "")
	f.exec("DELETE FROM storage_pools WHERE workspace_id=$1", f.ws)
	check("empty folder", f.act("trash", "empty", void, nil), "", "trash void")

	dead := f.list("shortcut")["dead"]
	d.files["nowhere"] = &cleanupDriveFile{owner: "one", name: "back", mime: "text/plain", parent: "docs"}
	check("repaired shortcut", f.act("trash", "shortcut", dead, nil), "not_broken", "")
	delete(d.files, "nowhere")
	check("broken shortcut", f.act("trash", "shortcut", dead, nil), "", "trash dead")

	trash := f.list("trash")
	d.files["taken"] = &cleanupDriveFile{owner: "one", name: "bin.txt", mime: "text/plain", parent: "root-one"}
	check("name taken", f.act("restore", "trash", trash["bin"], nil), "collision", "")
	delete(d.files, "taken")
	check("folder delete", f.act("delete", "", trash["bindir"], nil), "denied", "")
	check("nested delete", f.act("delete", "", trash["inbin"], nil), "parent_trashed", "")
	copyA := f.list("large&min_bytes=1")["copyA"]
	check("delete outside trash", f.act("delete", "", copyA, nil), "not_trashed", "")
	// Restored elsewhere after the review.
	d.files["bin"].trashed, d.files["bin"].explicit = false, false
	check("restored meanwhile", f.act("delete", "", trash["bin"], nil), "changed", "")
	d.files["bin"].trashed, d.files["bin"].explicit = true, true
	d.fail = func(method, id string) int {
		if method == "DELETE" {
			return 500
		}
		return 0
	}
	check("failed delete", f.act("delete", "", trash["bin"], nil), "unverified", "")
	d.fail = nil
	check("delete", f.act("delete", "", trash["bin"], nil), "", "delete bin")
	check("repeated delete", f.act("delete", "", trash["bin"], nil), "missing", "")
	if _, ok := f.list("trash")["bin"]; ok {
		t.Fatal("deleted file still listed")
	}
}

func TestCleanupDuplicatesKeepOne(t *testing.T) {
	f := setupCleanup(t)
	f.scan()
	files := f.list("large&min_bytes=1000")
	ref := func(id string) *cleanupRef { return &cleanupRef{files[id].AccountID, id} }
	d := f.drive
	d.files["copyC"].md5 = "edited"
	if r := f.act("trash", "duplicate", files["copyA"], ref("copyC")); r.Code != "keep_invalid" || d.wrote() != "" {
		t.Fatal(r)
	}
	d.files["copyC"].md5 = "m-same"
	d.files["copyC"].trashed = true
	if r := f.act("trash", "duplicate", files["copyA"], ref("copyC")); r.Code != "keep_invalid" || d.wrote() != "" {
		t.Fatal(r)
	}
	d.files["copyC"].trashed = false

	// Two requests that keep each other's target must not remove both copies.
	// Slow writes let both check before either one changes anything.
	d.hook = func(method, _ string) {
		if method == "PATCH" {
			time.Sleep(200 * time.Millisecond)
		}
	}
	var wg sync.WaitGroup
	results := make([]cleanupResult, 2)
	for i, pair := range [][2]string{{"copyA", "copyC"}, {"copyC", "copyA"}} {
		wg.Go(func() { results[i] = f.act("trash", "duplicate", files[pair[0]], ref(pair[1])) })
	}
	wg.Wait()
	if d.files["copyA"].trashed == d.files["copyC"].trashed || results[0].OK == results[1].OK {
		t.Fatal(results)
	}
}

func TestCleanupAccess(t *testing.T) {
	f := setupCleanup(t)
	f.scan()
	files := f.list("large&min_bytes=1000")
	bin := f.list("trash")["bin"]
	target := func(i cleanupItem, keep *cleanupRef) cleanupTarget {
		return cleanupTarget{cleanupRef{i.AccountID, i.FileID}, i.Version, keep}
	}
	a, b := target(files["copyA"], nil), target(files["copyB"], nil)
	kept := a
	kept.Keep = &b.cleanupRef
	for name, body := range map[string]fiber.Map{
		"unconfirmed":     {"action": "trash", "category": "large", "items": []cleanupTarget{a}},
		"delete action":   {"action": "delete", "category": "trash", "confirm": true, "items": []cleanupTarget{a}},
		"no kept copy":    {"action": "trash", "category": "duplicate", "confirm": true, "items": []cleanupTarget{a}},
		"kept is removed": {"action": "trash", "category": "duplicate", "confirm": true, "items": []cleanupTarget{kept, {b.cleanupRef, b.Version, &cleanupRef{f.two, "copyC"}}}},
		"repeated":        {"action": "trash", "category": "large", "confirm": true, "items": []cleanupTarget{a, a}},
		"empty":           {"action": "trash", "category": "large", "confirm": true},
	} {
		t.Run(name, func(*testing.T) { f.call("POST", "/actions", body, 400, nil) })
	}
	f.call("POST", "/delete", fiber.Map{"confirm": "yes", "items": []cleanupTarget{target(bin, nil)}}, 400, nil)
	f.call("GET", "/items?category=nope", nil, 400, nil)
	f.call("GET", "/items?category=large&cursor=x", nil, 400, nil)

	f.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1", f.org)
	f.call("POST", "/delete", fiber.Map{"confirm": cleanupDeleteConfirm, "items": []cleanupTarget{target(bin, nil)}}, 403, nil)

	// Access lost while Google is being read stops the write.
	f.drive.hook = func(_, id string) {
		if id == "copyA" {
			f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
		}
	}
	if r := f.act("trash", "large", files["copyA"], nil); r.Code != "denied" {
		t.Fatal(r)
	}
	f.drive.hook = nil
	f.call("GET", "/summary", nil, 403, nil)
	f.call("POST", "/scan", fiber.Map{"start": true}, 403, nil)
	f.exec("UPDATE organization_members SET role='owner' WHERE organization_id=$1", f.org)

	// An account of another workspace is out of reach.
	f.exec("UPDATE storage_accounts SET workspace_id=$2 WHERE id=$1", f.two, f.other)
	if r := f.act("trash", "large", files["copyC"], nil); r.Code != "denied" {
		t.Fatal(r)
	}
	f.want("writes", f.drive.wrote(), "")
	f.want("other workspace", f.ids("large&min_bytes=1000&account_id="+f.two.String()), "")
}

func TestCleanupScanResumes(t *testing.T) {
	f := setupCleanup(t)
	d := f.drive
	lists := 0
	d.fail = func(_, id string) int {
		if id == "" {
			if lists++; lists > 2 {
				return 429
			}
		}
		return 0
	}
	var s struct {
		Done     bool
		Accounts []cleanupScanView
	}
	f.call("POST", "/scan", fiber.Map{"start": true, "account_ids": []uuid.UUID{f.one}}, 200, &s)
	if !s.Done || len(s.Accounts) != 1 || s.Accounts[0].Failure != "quota" || s.Accounts[0].Files != 6 || s.Accounts[0].FinishedAt != nil {
		t.Fatalf("%+v", s)
	}
	d.fail = nil
	// A listing that expired starts over instead of leaving a gap.
	expired := false
	d.fail = func(_, id string) int {
		if id == "" && !expired {
			expired = true
			return 410
		}
		return 0
	}
	f.call("POST", "/scan", fiber.Map{"start": true, "account_ids": []uuid.UUID{f.one}}, 200, &s)
	if s.Done || s.Accounts[0].Files != 0 {
		t.Fatalf("%+v", s)
	}
	f.call("POST", "/scan", fiber.Map{"start": false, "account_ids": []uuid.UUID{f.one}}, 200, &s)
	if !s.Done || s.Accounts[0].Files != 12 || s.Accounts[0].State != "complete" {
		t.Fatalf("%+v", s)
	}
}

func TestCleanupOtherProviders(t *testing.T) {
	f := setupCleanup(t)
	id := uuid.New()
	f.exec(`INSERT INTO storage_accounts(id,organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,status) SELECT $1,$2,$3,id,$4,'s3',$5,'active' FROM providers WHERE protocol='s3_compatible' LIMIT 1`, id, f.org, f.ws, f.uid, id.String())
	f.exec("INSERT INTO category_scans(account_id,revision,generation,indexed,failure,partial) VALUES($1,1,gen_random_uuid(),true,'',false)", id)
	f.exec(`INSERT INTO category_local_files(account_id,object_key,generation,category,search_name,entry) VALUES
 ($1,'k1',gen_random_uuid(),'other','x','{"name":"x.bin","prefix":"a/b/","type":"file","size":900000000,"last_modified":"2019-01-01T00:00:00Z"}'),
 ($1,'k2',gen_random_uuid(),'other','y','{"name":"y.bin","type":"file","size":5,"last_modified":"2019-01-01T00:00:00Z"}')`, id)
	var items []cleanupItem
	f.call("GET", "/items?category=large&account_id="+id.String(), nil, 200, &items)
	if len(items) != 1 || *items[0].Key != "a/b/x.bin" || len(items[0].Actions) != 0 || items[0].Reason != "no_trash_support" || items[0].Owned != nil {
		t.Fatalf("%+v", items)
	}
	f.call("GET", "/items?category=old&account_id="+id.String(), nil, 200, &items)
	if len(items) != 2 {
		t.Fatal(items)
	}
	var folders []cleanupFolder
	meta := f.call("GET", "/folders?account_id="+id.String(), nil, 200, &folders)
	if len(folders) != 1 || *folders[0].Key != "a" || folders[0].Folders != 1 || folders[0].Size != 900000000 || meta["direct"].(map[string]any)["size"] != 5.0 {
		t.Fatal(folders, meta)
	}
	f.call("GET", "/folders?parent=a&account_id="+id.String(), nil, 200, &folders)
	if len(folders) != 1 || *folders[0].Key != "a/b" || folders[0].Files != 1 {
		t.Fatal(folders)
	}
	if r := f.act("trash", "large", cleanupItem{AccountID: id, FileID: "k1", Version: "x"}, nil); r.Code != "denied" {
		t.Fatal(r)
	}
}
