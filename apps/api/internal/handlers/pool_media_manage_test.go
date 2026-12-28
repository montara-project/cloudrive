package handlers

import (
	"strings"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
)

func TestPoolMediaManageAndNoRetry(t *testing.T) {
	f, md := setupPoolMediaTest(t)
	pool := f.create(f.editor)
	base := "/" + f.ws.String() + "/pools/" + pool.ID.String()

	// Seed folder cache so we can verify invalidation.
	_ = f.files(pool.ID, "")

	// Create folder: invalid name, collision, success (owner preferred).
	if _, st, _ := mediaReq(t, f.api, "POST", base+"/folders", fiber.Map{"folder_id": "root1", "name": "../bad"}, nil); st != 400 {
		t.Fatalf("bad folder name: %d", st)
	}
	if _, st, _ := mediaReq(t, f.api, "POST", base+"/folders", fiber.Map{"folder_id": "root1", "name": "Sub"}, nil); st != 409 {
		t.Fatalf("collision folder: %d", st)
	}
	body, st, _ := mediaReq(t, f.api, "POST", base+"/folders", fiber.Map{"folder_id": "root1", "name": "Reports"}, nil)
	if st != 201 || !strings.Contains(string(*body), f.owner.String()) {
		t.Fatalf("create folder: st=%d body=%s", st, *body)
	}

	// Read-only subfolder cannot create folders.
	f.drive.files["deep"].owner = "solo"
	f.drive.files["deep"].access = map[string]string{"editor": "reader"}
	md.writeCalls = 0
	if _, st, _ := mediaReq(t, f.api, "POST", base+"/folders", fiber.Map{"folder_id": "deep", "name": "Nope"}, nil); st != 403 || md.writeCalls != 0 {
		t.Fatalf("readonly mkdir: st=%d writes=%d", st, md.writeCalls)
	}
	f.drive.files["deep"].owner = "editor"
	f.drive.files["deep"].access = map[string]string{"owner": "writer"}

	// Rename validation & success.
	if _, st, _ := mediaReq(t, f.api, "PATCH", base+"/files/a", fiber.Map{"folder_id": "root1", "name": "x", "destination_id": "sub"}, nil); st != 400 {
		t.Fatalf("both name and dest: %d", st)
	}
	if _, st, _ := mediaReq(t, f.api, "PATCH", base+"/files/root1", fiber.Map{"folder_id": "root1", "name": "Nope"}, nil); st != 400 {
		t.Fatalf("rename root: %d", st)
	}
	if _, st, _ := mediaReq(t, f.api, "PATCH", base+"/files/a", fiber.Map{"folder_id": "root1", "name": "renamed.txt"}, nil); st != 200 {
		t.Fatalf("rename: %d", st)
	}
	var cachedName string
	if err := f.db.QueryRow("SELECT name FROM storage_pool_files WHERE pool_id=$1 AND file_id='a'", pool.ID).Scan(&cachedName); err != nil || cachedName != "renamed.txt" {
		t.Fatalf("cache rename: %q err=%v", cachedName, err)
	}

	// Move validation (self, descendant, same folder) & success.
	if _, st, _ := mediaReq(t, f.api, "PATCH", base+"/files/sub", fiber.Map{"folder_id": "root1", "destination_id": "sub"}, nil); st != 400 {
		t.Fatalf("move self: %d", st)
	}
	if _, st, _ := mediaReq(t, f.api, "PATCH", base+"/files/sub", fiber.Map{"folder_id": "root1", "destination_id": "deep"}, nil); st != 400 {
		t.Fatalf("move descendant: %d", st)
	}
	if _, st, _ := mediaReq(t, f.api, "PATCH", base+"/files/a", fiber.Map{"folder_id": "root1", "destination_id": "root1"}, nil); st != 400 {
		t.Fatalf("move same: %d", st)
	}
	if _, st, _ := mediaReq(t, f.api, "PATCH", base+"/files/a", fiber.Map{"folder_id": "root1", "destination_id": "sub"}, nil); st != 200 {
		t.Fatalf("move: %d", st)
	}
	var cachedParent string
	if err := f.db.QueryRow("SELECT parent_id FROM storage_pool_files WHERE pool_id=$1 AND file_id='a'", pool.ID).Scan(&cachedParent); err != nil || cachedParent != "sub" {
		t.Fatalf("cache move: %q err=%v", cachedParent, err)
	}

	// Trash requires exact confirm, blocks root, reversible only, updates cache.
	if _, st, _ := mediaReq(t, f.api, "POST", base+"/files/a/trash", fiber.Map{"folder_id": "sub", "confirm": "wrong"}, nil); st != 400 {
		t.Fatalf("bad confirm: %d", st)
	}
	if _, st, _ := mediaReq(t, f.api, "POST", base+"/files/root1/trash", fiber.Map{"folder_id": "root1", "confirm": "root1"}, nil); st != 400 {
		t.Fatalf("trash root: %d", st)
	}
	if _, st, _ := mediaReq(t, f.api, "POST", base+"/files/a/trash", fiber.Map{"folder_id": "sub", "confirm": "a"}, nil); st != 200 || md.lastTrash != "a" {
		t.Fatalf("trash: st=%d lastTrash=%q", st, md.lastTrash)
	}
	var count int
	_ = f.db.QueryRow("SELECT count(*) FROM storage_pool_files WHERE pool_id=$1 AND file_id='a'", pool.ID).Scan(&count)
	if count != 0 {
		t.Fatalf("trashed file still cached")
	}

	// Write failure never auto-retries.
	md.writeCalls = 0
	md.writeErr = connectors.ErrPoolUnavailable
	if _, st, _ := mediaReq(t, f.api, "POST", base+"/files/b/trash", fiber.Map{"folder_id": "root1", "confirm": "b"}, nil); st != 502 || md.writeCalls != 1 {
		t.Fatalf("trash no retry: st=%d writes=%d", st, md.writeCalls)
	}
	md.writeCalls = 0
	if _, st, _ := mediaReq(t, f.api, "POST", base+"/folders", fiber.Map{"folder_id": "root1", "name": "RetryCheck"}, nil); st != 502 || md.writeCalls != 1 {
		t.Fatalf("mkdir no retry: st=%d writes=%d", st, md.writeCalls)
	}
}

func TestPoolMediaRejectDowngradedWriter(t *testing.T) {
	f, md := setupPoolMediaTest(t)
	pool := f.create(f.editor)
	// The editor still owns b, but now has read-only access at the pool root.
	f.drive.files["root1"].access = map[string]string{"editor": "reader"}
	f.drive.files["b"].access = map[string]string{"owner": "reader"}
	route := "/" + f.ws.String() + "/pools/" + pool.ID.String() + "/files/b/trash"
	if _, status, _ := mediaReq(t, f.api, "POST", route, fiber.Map{"folder_id": "root1", "confirm": "b"}, nil); status != 403 || md.writeCalls != 0 {
		t.Fatalf("downgraded member: status=%d writes=%d", status, md.writeCalls)
	}
}
