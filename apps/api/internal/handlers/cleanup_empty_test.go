package handlers

import (
	"context"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func (src autoSource) CleanupEmpty(_ context.Context, id string) (bool, error) {
	return id == "void", nil
}

func TestPoolAutoEmpty(t *testing.T) {
	f, s := setupAuto(t)
	for _, a := range []uuid.UUID{f.owner, f.editor} {
		own := a == f.owner
		s.pages[a] = map[string]connectors.PoolPage{"": {Items: []connectors.PoolFile{suggestFolder("void", "Void", "p-owner", "Owner", "", own, true, true, true)}}}
		s.setInspect(a, "void", autoInspectFolder("void", "Void", "p-owner", map[bool]string{true: "p-owner", false: "p-editor"}[own], own, own, true, true, known(100, 40)))
	}
	res := f.auto()
	if res.Created != 0 || len(res.Empty) != 1 || res.Empty[0].FolderID != "void" {
		t.Fatalf("%+v", res)
	}
	f.call("POST", "/auto", fiber.Map{"include_empty": []string{"void"}}, 200, &res)
	if res.Created != 1 {
		t.Fatalf("%+v", res)
	}
}

func TestCleanupEmptyPool(t *testing.T) {
	f := setupCleanup(t)
	f.scan()
	id := uuid.New()
	f.exec("INSERT INTO storage_pools(id,workspace_id,name,folder_id,folder_name) VALUES($1,$2,'Pool','void','Void')", id, f.ws)
	f.exec("INSERT INTO storage_pool_members(pool_id,account_id,role,permission_id,status,checked_at) VALUES($1,$2,'owner','one','ok',now())", id, f.one)
	t.Cleanup(func() { f.exec("DELETE FROM storage_pools WHERE id=$1", id) })
	i := f.list("empty")["void"]
	if i.PoolID == nil || *i.PoolID != id {
		t.Fatalf("%+v", i)
	}
	var totals map[uuid.UUID]*connectors.FolderContents
	f.call("GET", "/pools", nil, 200, &totals)
	if v := totals[id]; v == nil || !v.CanTrash || v.Files+v.Folders != 0 || v.Version != i.Version {
		t.Fatalf("%+v", v)
	}
	r := emptyRequest{cleanupRef: cleanupRef{i.AccountID, i.FileID}, Version: i.Version, PoolID: id, Action: "trash", Confirm: true}
	folder := f.drive.files["void"]
	f.exec("UPDATE storage_pool_members SET status='read_only' WHERE pool_id=$1", id)
	if len(f.list("empty")["void"].Actions) != 1 {
		t.Fatal("read-only pool offered Trash")
	}
	f.call("POST", "/empty", r, 403, nil)
	f.exec("UPDATE storage_pool_members SET status='ok' WHERE pool_id=$1", id)
	folder.denied = true
	f.call("POST", "/empty", r, 403, nil)
	folder.denied = false
	folder.owner, folder.shared = "two", true
	f.call("POST", "/empty", r, 403, nil)
	folder.owner, folder.shared = "one", false
	f.drive.fail = func(_, id string) int {
		if id == "" {
			return 500
		}
		return 0
	}
	f.call("POST", "/empty", r, 409, nil)
	f.drive.fail = nil
	for _, child := range []string{"copyA", "sub"} {
		f.drive.files[child].parent = "void"
		f.call("POST", "/empty", r, 409, nil)
		f.drive.files[child].parent = "docs"
	}
	if got := f.drive.wrote(); got != "" {
		t.Fatal(got)
	}
	f.drive.files["bin"].parent = "void"
	f.drive.files["copyA"].parent = "void"
	f.drive.files["sub"].parent = "void"
	f.call("GET", "/pools", nil, 200, &totals)
	if v := totals[id]; v == nil || v.Files != 1 || v.Folders != 1 || v.Bytes != 1000 {
		t.Fatalf("%+v", v)
	}
	f.drive.files["copyA"].parent = "root-one"
	f.drive.files["sub"].parent = "docs"
	f.call("POST", "/empty", r, 200, nil)
	if got := f.drive.wrote(); got != "trash void" || !folder.trashed {
		t.Fatal(got)
	}
	checkHidden(t, f)
}

func checkHidden(t *testing.T, f *cleanupFixture) {
	t.Helper()
	var ok bool
	err := f.db.QueryRow(`SELECT EXISTS(SELECT FROM storage_pool_disabled WHERE workspace_id=$1 AND folder_id='void') AND NOT EXISTS(SELECT FROM storage_pools WHERE workspace_id=$1 AND folder_id='void')`, f.ws).Scan(&ok)
	if err != nil || !ok {
		t.Fatalf("not disabled: %v", err)
	}
}

func TestCleanupEmptyHide(t *testing.T) {
	for _, pool := range []bool{true, false} {
		f := setupCleanup(t)
		f.scan()
		i := f.list("empty")["void"]
		r := emptyRequest{cleanupRef: cleanupRef{i.AccountID, i.FileID}, Version: i.Version, Action: "hide", Confirm: true}
		if pool {
			r.PoolID = uuid.New()
			f.exec("INSERT INTO storage_pools(id,workspace_id,name,folder_id,folder_name) VALUES($1,$2,'Pool','void','Void')", r.PoolID, f.ws)
		}
		calls := 0
		f.drive.hook = func(string, string) { calls++ }
		f.call("POST", "/empty", r, 200, nil)
		if calls != 0 || f.drive.files["void"].trashed {
			t.Fatal("Hide contacted Drive")
		}
		checkHidden(t, f)
		if f.ids("empty") != "" {
			t.Fatal("hidden folder still listed")
		}
		f.call("POST", "/unhide", fiber.Map{"folder_id": "void"}, 200, nil)
		if f.ids("empty") != "void" {
			t.Fatal("folder still hidden after enabling detection")
		}
	}
}
