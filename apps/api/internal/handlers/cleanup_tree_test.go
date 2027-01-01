package handlers

import (
	"testing"

	"github.com/gofiber/fiber/v3"
)

func setupEmptyTree(t *testing.T) *cleanupFixture {
	f := setupCleanup(t)
	for id, parent := range map[string]string{"middle": "void", "leaf": "middle"} {
		child := *f.drive.files["void"]
		child.name, child.parent = id, parent
		f.drive.files[id] = &child
	}
	f.drive.files["bin"].parent = "leaf"
	f.scan()
	return f
}

func TestCleanupEmptyTree(t *testing.T) {
	f := setupEmptyTree(t)
	items := f.list("empty")
	for id, want := range map[string]int64{"void": 2, "middle": 1, "leaf": 0} {
		if count := items[id].EmptyDescendants; count == nil || *count != want {
			t.Fatalf("%s: %+v", id, items[id])
		}
	}
	h := s3GatewayHandler{app: f.app}
	badge := func(id string) bool {
		entries := []DriveEntry{{ID: id, Type: "folder", AccountID: f.one.String(), ProviderSlug: "google_drive"}}
		h.markEmpty(t.Context(), f.ws, entries)
		return entries[0].EmptySubtree
	}
	f.exec(`INSERT INTO cleanup_items(account_id,file_id,generation,name,mime_type,quota_bytes,md5,sha256,parent_id,target_id,created_at,modified_at,shared,trashed,explicitly_trashed,version,scoped)
 SELECT account_id,'level'||n,generation,'Level',$2,0,'','','level'||(n-1),'',now(),now(),false,false,false,'v',true
 FROM cleanup_scans CROSS JOIN generate_series(1,101) n WHERE account_id=$1`, f.one, cleanupFolderMime)
	if badge("level1") || !badge("level2") {
		t.Fatal("unexpected depth limit")
	}
	f.exec("DELETE FROM cleanup_items WHERE account_id=$1 AND file_id LIKE 'level%'", f.one)
	if !badge("void") || !badge("leaf") || badge("docs") || badge("unknown") {
		t.Fatal("incorrect indexed badges")
	}
	f.exec("UPDATE cleanup_scans SET partial=true WHERE account_id=$1", f.one)
	if badge("void") {
		t.Fatal("partial index marked empty")
	}
	f.exec("UPDATE cleanup_scans SET partial=false WHERE account_id=$1", f.one)
	f.exec("UPDATE cleanup_items SET parent_id='leaf' WHERE account_id=$1 AND file_id='big'", f.one)
	if badge("void") || len(f.list("empty")) != 0 {
		t.Fatal("ignored deep file")
	}
	f.exec("UPDATE cleanup_items SET parent_id='docs' WHERE account_id=$1 AND file_id='big'", f.one)
	f.exec("UPDATE cleanup_items SET parent_id='leaf' WHERE account_id=$1 AND file_id='void'", f.one)
	if badge("void") || len(f.list("empty")) != 0 {
		t.Fatal("cycle marked empty")
	}
}

func TestCleanupEmptyBatch(t *testing.T) {
	for _, mode := range []string{"trash", "late", "denied", "conflict", "hide"} {
		t.Run(mode, func(t *testing.T) {
			f := setupEmptyTree(t)
			items := f.list("empty")
			action := "trash"
			calls := 0
			switch mode {
			case "late":
				f.drive.files["copyA"].parent = "leaf"
			case "denied":
				f.drive.files["leaf"].denied = true
			case "conflict":
				f.drive.fail = func(method, id string) int {
					if method == "PATCH" && id == "leaf" {
						return 409
					}
					return 0
				}
			case "hide":
				action = "hide"
				f.drive.hook = func(string, string) { calls++ }
			}
			var results []emptyResult
			f.call("POST", "/empty", fiber.Map{"action": action, "confirm": true, "items": []cleanupItem{items["void"], items["middle"]}}, 200, &results)
			if len(results) != 3 || results[0].FileID != "leaf" || results[1].FileID != "middle" || results[2].FileID != "void" {
				t.Fatalf("%+v", results)
			}
			writes := f.drive.wrote()
			if mode == "late" || mode == "denied" || mode == "conflict" {
				if results[0].OK || results[0].Error == "" || results[1].Code != "child_failed" || results[2].Code != "child_failed" || writes != "" {
					t.Fatalf("%+v writes %s", results, writes)
				}
				return
			}
			for _, r := range results {
				if !r.OK {
					t.Fatalf("%+v", r)
				}
			}
			if action == "trash" {
				if writes != "trash leaf,trash middle,trash void" {
					t.Fatal(writes)
				}
			} else {
				if calls != 0 || writes != "" {
					t.Fatal("Hide contacted Drive")
				}
				f.drive.hook = nil
				if len(f.list("empty")) != 0 {
					t.Fatal("not all folders hidden")
				}
				for _, r := range results {
					f.call("POST", "/unhide", fiber.Map{"folder_id": r.FileID}, 200, nil)
				}
				if len(f.list("empty")) != 3 {
					t.Fatal("unhide failed")
				}
			}
		})
	}
}

func TestPoolEmptyBadge(t *testing.T) {
	f := setupPools(t)
	pool := f.create(f.editor)
	badge := func() bool {
		var files []struct {
			ID    string
			Empty bool `json:"empty_subtree"`
		}
		f.call("GET", "/"+pool.ID.String()+"/files", nil, 200, &files)
		if len(files) == 0 || files[0].ID != "sub" {
			t.Fatal(files)
		}
		return files[0].Empty
	}
	if badge() {
		t.Fatal("unindexed folder marked empty")
	}
	f.exec(`INSERT INTO cleanup_scans(account_id,epoch,generation,running,finished_at)
 SELECT id,category_epoch,gen_random_uuid(),false,now() FROM storage_accounts WHERE id=$1`, f.owner)
	f.exec(`INSERT INTO cleanup_items(account_id,file_id,generation,name,mime_type,quota_bytes,md5,sha256,parent_id,target_id,created_at,modified_at,shared,trashed,explicitly_trashed,version,scoped)
 SELECT account_id,'sub',generation,'Sub',$2,0,'','','root1','',now(),now(),true,false,false,'v',true FROM cleanup_scans WHERE account_id=$1`, f.owner, cleanupFolderMime)
	if !badge() {
		t.Fatal("missing indexed folder badge")
	}
	f.exec("UPDATE cleanup_scans SET running=true WHERE account_id=$1", f.owner)
	if badge() {
		t.Fatal("incomplete scan marked empty")
	}
}
