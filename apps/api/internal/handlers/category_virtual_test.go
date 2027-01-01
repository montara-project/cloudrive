package handlers

import (
	"slices"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const testBlob = "cloudrive-0b0ea2d4-6a3c-4f6e-9d53-2f0c8a7f1e11"

// The SQL filter for stored rows must decide like the Go rule for live names.
func TestVirtualProtectRule(t *testing.T) {
	f := setupScale(t)
	for _, name := range []string{testBlob, "CLOUDRIVE-0B0EA2D4-6A3C-4F6E-9D53-2F0C8A7F1E11", "dir/" + testBlob, `dir\` + testBlob, testBlob + "/child.txt", testBlob + ". .", testBlob + "::$DATA", testBlob + ":x/y",
		testBlob + ".txt", "x-" + testBlob, "cloudrive-notes", testBlob + "0", "a" + testBlob + "/b", "", "report.pdf"} {
		var hidden bool
		if err := f.db.QueryRow("SELECT NOT "+notVirtualBlob("$1::text"), name).Scan(&hidden); err != nil {
			t.Fatal(err)
		}
		if hidden != connectors.IsVirtualBlob(name) {
			t.Errorf("%q: SQL %v, Go %v", name, hidden, !hidden)
		}
	}
}

func TestVirtualProtectCategories(t *testing.T) {
	f := setupPoolCategories(t)
	blob := poolItem("blob", "my_drive", "")
	blob.Name = testBlob
	f.items[f.owner] = append(f.items[f.owner], blob)
	f.scan(f.owner)
	if n := f.number("SELECT count(*) FROM category_objects WHERE workspace_id=$1 AND search_name=$2", f.ws, testBlob); n != 0 {
		t.Fatal("a pool file was indexed")
	}
	all := "?source=my_drive&accounts=" + f.owner.String()
	if got := f.list(f.ws, all, 200).ids(); got != "a,decoy,deepfile,ownprivate" {
		t.Fatal(got)
	}
	// A file that takes a managed name leaves the index with its next change.
	a := f.source(f.owner)
	delta := func(id, name string) {
		t.Helper()
		st, err := f.pg.Read(t.Context(), a)
		if err == nil {
			err = f.pg.Write(t.Context(), a, st, categoryBatch{Delta: true, Complete: true, Files: []DriveEntry{{ID: id, Name: name, Type: "file", Source: "my_drive"}}})
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	delta("decoy", testBlob)
	if got := f.list(f.ws, all, 200).ids(); got != "a,deepfile,ownprivate" {
		t.Fatal(got)
	}
	// Rows stored before the rule existed stay hidden, in search as well.
	f.exec("UPDATE category_objects SET search_name=$2 WHERE workspace_id=$1 AND object_key=$3", f.ws, testBlob, categoryObjectKey("ownprivate"))
	for _, q := range []string{all, all + "&category=other", all + "&q=cloudrive-"} {
		if slices.ContainsFunc(f.list(f.ws, q, 200).Data, func(e categoryEntry) bool { return e.ID == "ownprivate" }) {
			t.Error(q, "shows a stale pool file")
		}
	}
}

func TestVirtualProtectCleanup(t *testing.T) {
	f := setupCleanup(t)
	old := time.Now().AddDate(-3, 0, 0).UTC()
	add := func(id string, trashed bool) {
		f.drive.files[id] = &cleanupDriveFile{owner: "one", name: testBlob, mime: "application/octet-stream", parent: "root-one", md5: "m-big", size: 500 << 20, modified: old, trashed: trashed, explicit: trashed}
	}
	add("blob", false)
	add("blobbin", true)
	f.scan()
	pg := poolCategoryFixture{poolFixture: &poolFixture{scaleFixture: f.scaleFixture}}
	if n := pg.number("SELECT count(*) FROM cleanup_items WHERE file_id LIKE 'blob%'"); n != 0 {
		t.Fatal("a pool file was stored")
	}
	for query, want := range map[string]string{"large": "big", "old": "big", "trash": "bin,bindir,inbin"} {
		if got := f.ids(query); got != want {
			t.Errorf("%s: %s", query, got)
		}
	}
	var groups []cleanupGroup
	f.call("GET", "/duplicates", nil, 200, &groups)
	if len(groups) != 1 || groups[0].MD5 != "m-same" {
		t.Fatalf("a pool file counts as a duplicate: %+v", groups)
	}

	// A crafted request with the exact live version is refused before any write.
	src, err := (&s3GatewayHandler{app: f.app}).cleanupSource(f.ctx, f.ws, f.one)
	if err != nil {
		t.Fatal(err)
	}
	live := func(id string) cleanupItem {
		t.Helper()
		file, err := src.CleanupInspect(f.ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		return cleanupItem{AccountID: f.one, FileID: id, Version: file.Version}
	}
	for _, c := range [][3]string{{"trash", "large", "blob"}, {"restore", "trash", "blobbin"}, {"delete", "trash", "blobbin"}} {
		if r := f.act(c[0], c[1], live(c[2]), nil); r.OK || r.Code != "denied" {
			t.Errorf("%v: %+v", c, r)
		}
	}
	// Nor may a user's only copy go because a pool holds the same bytes.
	if r := f.act("trash", "duplicate", live("big"), &cleanupRef{f.one, "blob"}); r.Code != "keep_invalid" {
		t.Errorf("%+v", r)
	}
	if got := f.drive.wrote(); got != "" {
		t.Fatal(got)
	}

	// Stale rows are hidden from lists, totals and folder usage.
	usage := func() (n int64) {
		var folders []cleanupFolder
		f.call("GET", "/folders?account_id="+f.one.String(), nil, 200, &folders)
		for _, d := range folders {
			n += d.Size
		}
		return
	}
	before := usage()
	f.exec("UPDATE cleanup_items SET name=$1 WHERE file_id='big'", testBlob)
	if got := f.ids("large"); got != "" {
		t.Error("stale row listed", got)
	}
	if after := usage(); before-after != 500<<20 {
		t.Error("stale row counted", before, after)
	}
}

func TestVirtualProtectOtherProviders(t *testing.T) {
	f := setupCleanup(t)
	id := uuid.New()
	f.exec(`INSERT INTO storage_accounts(id,organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,status) SELECT $1,$2,$3,id,$4,'s3',$5,'active' FROM providers WHERE protocol='s3_compatible' LIMIT 1`, id, f.org, f.ws, f.uid, id.String())
	pg := &poolCategoryFixture{poolFixture: &poolFixture{scaleFixture: f.scaleFixture}, pg: postgresCategories{f.db}}
	a := pg.source(id)
	st, err := pg.pg.Read(t.Context(), a)
	if err != nil {
		t.Fatal(err)
	}
	old := time.Now().AddDate(-3, 0, 0)
	files := []DriveEntry{{Name: "x.bin", Prefix: "a/", Type: "file", Size: 9 << 30, LastModified: old}, {Name: testBlob, Type: "file", Size: 9 << 30, LastModified: old}, {Name: testBlob, Prefix: "a/", Type: "file", Size: 9 << 30, LastModified: old}}
	if err := pg.pg.Write(t.Context(), a, st, categoryBatch{Generation: uuid.New(), Complete: true, Files: files}); err != nil {
		t.Fatal(err)
	}
	if n := pg.number("SELECT count(*) FROM category_local_files WHERE account_id=$1", id); n != 1 {
		t.Fatal("pool files were indexed", n)
	}
	f.exec(`INSERT INTO category_local_files(account_id,object_key,generation,category,search_name,entry) VALUES
 ($1,'stale',gen_random_uuid(),'other',$2,jsonb_build_object('name',$2::text,'type','file','size',9000000000,'last_modified','2019-01-01T00:00:00Z'))`, id, testBlob)
	for _, category := range []string{"large", "old"} {
		var items []cleanupItem
		f.call("GET", "/items?category="+category+"&account_id="+id.String(), nil, 200, &items)
		if len(items) != 1 || items[0].Name != "x.bin" {
			t.Errorf("%s: %+v", category, items)
		}
	}
	var folders []cleanupFolder
	meta := f.call("GET", "/folders?account_id="+id.String(), nil, 200, &folders)
	if direct, _ := meta["direct"].(map[string]any); direct["size"] != 0.0 {
		t.Error("stale row counted", meta)
	}
}

func TestVirtualProtectBalance(t *testing.T) {
	w := setupBalance(t)
	full := w.account("full", 9900, 10000)
	roomy := w.account("roomy", 1000, 10000)
	w.file(full, "stale", 900).Name = testBlob // indexed under an ordinary name
	w.file(full, "later", 500)
	w.file(full, "plain", 500)
	w.file(full, "blob", 900).Name = testBlob
	w.exec("UPDATE category_objects SET search_name=$1 WHERE object_key=$2", testBlob, categoryObjectKey("blob"))
	var policy balancePolicy
	policy.MinSize = 1
	ids, _, _, err := w.b.indexed(t.Context(), full, policy)
	if err != nil || slices.Contains(ids, "blob") || !slices.Contains(ids, "plain") {
		t.Fatal(ids, err)
	}
	p := w.proposal(full)
	if len(p.Items) != 2 {
		t.Fatalf("%+v", p.Items)
	}
	// Even an item proposed earlier is refused by the live check.
	w.files["later"].Name = testBlob
	w.exec("UPDATE balance_items SET name=$1 WHERE id=$2", testBlob, p.item(t, "later").ID)
	w.call("POST", "/proposals/"+p.ID.String()+"/approve", fiber.Map{"item_ids": []uuid.UUID{p.item(t, "later").ID, p.item(t, "plain").ID}, "confirm": true}, 200, &p)
	if i := p.item(t, "later"); i.State != "skipped" {
		t.Errorf("%+v", i)
	}
	if i := p.item(t, "plain"); i.State != "submitted" {
		t.Errorf("%+v", i)
	}
	for _, j := range w.jobs {
		if len(j.Items) != 1 || j.Items[0].FileID != "plain" {
			t.Errorf("%+v", j)
		}
	}
	body := fiber.Map{"source_account_id": full, "destination_account_id": roomy, "file_ids": []string{"blob"}, "confirm": "TRANSFER OWNERSHIP"}
	var res []ownershipResult
	w.call("POST", "/ownership", body, 200, &res)
	if len(res) != 1 || res[0].OK || res[0].Reason != "not_supported" || len(w.writes) != 0 {
		t.Fatalf("%+v %v", res, w.writes)
	}
}
