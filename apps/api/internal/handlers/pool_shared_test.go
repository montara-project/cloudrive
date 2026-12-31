package handlers

import (
	"context"
	"errors"
	"io"
	"slices"
	"strings"
	"sync"
	"testing"

	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func TestSharedPoolObjects(t *testing.T) {
	f := setupShared(t)
	first := f.put("docs/x y.txt", "one")
	if f.want("docs/x y.txt", "one").ID != first.ID {
		t.Fatal("another object was read")
	}
	second := f.put("docs/x y.txt", "second")
	if f.want("docs/x y.txt", "second"); second.ETag == first.ETag || f.named("x y.txt") != 1 || f.named("docs") != 1 {
		t.Fatal("the old version or a second folder is left")
	}
	f.put("docs-2/empty", "")
	f.want("docs-2/empty", "")
	f.put("docs/in/z.txt", "z")
	f.want("a.txt", "hello")
	f.want("B.txt", "world!")
	r, o, err := connectors.ReadRange(t.Context(), f.sharedPool, "docs/x y.txt", 2, 4, 6)
	if err != nil {
		t.Fatal(err)
	}
	if part, _ := io.ReadAll(r); string(part) != "con" || o.ID != second.ID {
		t.Fatalf("range %q of %v", part, o)
	}
	r.Close()
	// Names with a slash have no key.
	f.drive.files["slash"] = &poolDriveFile{parent: "root1", name: "not/a/key", owner: "owner"}
	for limit := range 9 {
		if limit == 0 {
			continue
		}
		if got := f.list("", "", limit); got != "B.txt a.txt docs-2/empty docs/in/z.txt docs/x y.txt private.txt" {
			t.Fatal(limit, got)
		}
		if got := f.list("", "/", limit); got != "B.txt Sub/ a.txt docs-2/ docs/ private.txt" {
			t.Fatal(limit, got)
		}
		if got := f.list("docs/", "/", limit); got != "docs/in/ docs/x y.txt" {
			t.Fatal(limit, got)
		}
		if got := f.list("doc", "", limit); got != "docs-2/empty docs/in/z.txt docs/x y.txt" {
			t.Fatal(limit, got)
		}
	}
	if got := f.list("none/", "", 5); got != "" {
		t.Fatal(got)
	}
	if err := f.DeleteObject(t.Context(), "docs/x y.txt"); err != nil {
		t.Fatal(err)
	}
	_, err = f.StatObject(t.Context(), "docs/x y.txt")
	f.fails(err, connectors.ErrMissing)
	f.fails(f.DeleteObject(t.Context(), "docs/x y.txt"), connectors.ErrMissing)
	for _, key := range []string{"", "/a", "a//b", "../a", "a/../b", "a/./b"} {
		_, err := f.PutObject(t.Context(), key, strings.NewReader("x"), 1, "")
		f.fails(err, connectors.ErrInvalidPath)
	}
	// A folder that only looks inside: "outside" is no child of the pool.
	_, err = f.StatObject(t.Context(), "Outside/x")
	f.fails(err, connectors.ErrMissing)
}

func TestSharedPoolBadBodiesKeepTheOldObject(t *testing.T) {
	f := setupShared(t)
	f.put("k", "old")
	for _, size := range []int64{4, 6, 0} {
		if _, err := f.PutObject(t.Context(), "k", strings.NewReader("12345"), size, ""); err == nil {
			t.Fatal("wrong size accepted", size)
		}
		f.want("k", "old")
	}
	if _, err := f.PutObject(t.Context(), "k", strings.NewReader("x"), -1, ""); err == nil {
		t.Fatal("unknown size accepted")
	}
	if f.named("k") != 1 {
		t.Fatal("a rejected body left a file")
	}
	f.put("k", "new")
	f.want("k", "new")
}

func TestSharedPoolCreateOnly(t *testing.T) {
	f := setupShared(t)
	token := uuid.NewString()
	create := func(key, body, token string) (connectors.Object, error) {
		return f.CreateObject(t.Context(), key, strings.NewReader(body), int64(len(body)), "", token)
	}
	_, err := create("a.txt", "other", token)
	f.fails(err, connectors.ErrCollision)
	f.want("a.txt", "hello")
	o, err := create("new", "body", token)
	if err != nil {
		t.Fatal(err)
	}
	again, err := f.CreateObject(t.Context(), "new", iotestReader{t}, 4, "", token)
	if err != nil || again.ID != o.ID {
		t.Fatal("the token wrote twice", err)
	}
	_, err = create("new", "body", uuid.NewString())
	f.fails(err, connectors.ErrCollision)

	// Every answer to the last byte is lost, and so is the check afterwards.
	lost := true
	token = uuid.NewString()
	ctx, cancel := context.WithCancel(t.Context())
	f.fake.fault = func(step, _ string) (error, bool) {
		if step == "last" {
			cancel() // no waiting for retries
		}
		if lost && slices.Contains([]string{"last", "status", "stop", "file"}, step) {
			return connectors.ErrPoolUploadUnclear, step == "last"
		}
		return nil, false
	}
	if _, err = f.CreateObject(ctx, "unclear", strings.NewReader("body"), 4, "", token); err == nil {
		t.Fatal("an unknown result was reported as success")
	}
	_, err = f.StatObject(t.Context(), "unclear")
	f.fails(err, connectors.ErrMissing) // not confirmed, so not visible
	if _, err = create("unclear", "body", token); err == nil {
		t.Fatal("a second object may exist")
	}
	lost = false
	f.fake.fault = nil
	if _, err = create("unclear", "body", token); err != nil || f.named("unclear") != 1 {
		t.Fatal(err, f.named("unclear"))
	}
	f.want("unclear", "body")

	var wg sync.WaitGroup
	var mu sync.Mutex
	won := 0
	for range 6 {
		wg.Go(func() {
			if _, err := create("fresh/race", "body", uuid.NewString()); err == nil {
				mu.Lock()
				won++
				mu.Unlock()
			}
		})
	}
	wg.Wait()
	if won != 1 || f.named("race") != 1 || f.named("fresh") != 1 {
		t.Fatalf("%d creates won, %d files, %d folders", won, f.named("race"), f.named("fresh"))
	}
}

type iotestReader struct{ t *testing.T }

func (r iotestReader) Read([]byte) (int, error) { r.t.Error("body was read again"); return 0, io.EOF }

// The new version counts from the moment it is stored, even if the old file
// cannot be removed.
func TestSharedPoolLeftoverVersions(t *testing.T) {
	f := setupShared(t)
	f.put("k", "one")
	broken := true
	f.fake.fault = func(step, _ string) (error, bool) {
		if broken && step == "trash" {
			return connectors.ErrPoolUnavailable, false
		}
		return nil, false
	}
	f.put("k", "two")
	f.put("k", "three")
	if f.want("k", "three"); f.named("k") != 3 || !strings.Contains(" "+f.list("", "", 1), " k ") {
		t.Fatal("leftovers", f.named("k"), f.list("", "", 1))
	}
	if err := f.DeleteObject(t.Context(), "k"); err == nil {
		t.Fatal("delete was not confirmed")
	}
	f.want("k", "three")
	broken = false
	if err := f.DeleteObject(t.Context(), "k"); err != nil || f.named("k") != 0 {
		t.Fatal("an old version came back", err)
	}
}

func TestSharedPoolSafety(t *testing.T) {
	f := setupShared(t)
	ctx := t.Context()
	// Two foreign files with one name: no guess, no replacement.
	f.drive.files["twin"] = &poolDriveFile{parent: "root1", name: "a.txt", owner: "owner", size: 1}
	_, err := f.StatObject(ctx, "a.txt")
	f.fails(err, connectors.ErrAmbiguousPath)
	_, err = f.PutObject(ctx, "a.txt", strings.NewReader("x"), 1, "")
	f.fails(err, connectors.ErrAmbiguousPath)
	f.fails(f.DeleteObject(ctx, "a.txt"), connectors.ErrAmbiguousPath)
	delete(f.drive.files, "twin")

	// An offline member: what is seen is served, the rest is unknown.
	f.drive.users[f.editor].err = connectors.ErrPoolUnavailable
	f.want("a.txt", "hello")
	_, err = f.StatObject(ctx, "nope")
	f.fails(err, connectors.ErrPoolUnavailable)
	_, err = f.ListObjects(ctx, "", "", "", 10)
	f.fails(err, connectors.ErrPoolUnavailable)
	_, err = f.CreateObject(ctx, "nope", strings.NewReader("x"), 1, "", uuid.NewString())
	f.fails(err, connectors.ErrPoolUnavailable)
	f.drive.users[f.editor].err = nil

	// The first account is full after all: another one takes the file.
	f.fake.fault = func(step, user string) (error, bool) {
		if step == "last" && user == "owner" {
			return connectors.ErrPoolStorageFull, false
		}
		return nil, false
	}
	f.put("moved", "body")
	if f.want("moved", "body"); f.named("moved") != 1 {
		t.Fatal("failover left a copy")
	}
	f.fake.fault = nil
	f.drive.users[f.owner].q, f.drive.users[f.editor].q = known(100, 2), known(100, 2)
	_, err = f.PutObject(ctx, "moved", strings.NewReader("too big"), 7, "")
	f.fails(err, connectors.ErrPoolStorageFull)
	f.want("moved", "body")

	if _, err := newSharedPool(WithStorageActor(ctx, f.uid), f.h, f.other, f.pool); !errors.Is(err, apperr.ErrNotFound) {
		t.Fatal("pool of another workspace opened", err)
	}
	if _, err := newSharedPool(ctx, f.h, f.poolFixture.ws, f.pool); err == nil {
		t.Fatal("opened without an actor")
	}
	f.exec("UPDATE organization_members SET role='member' WHERE user_id=$1", f.uid)
	_, err = f.StatObject(ctx, "a.txt")
	f.fails(err, apperr.ErrForbidden)
}

func TestSharedPoolMultipart(t *testing.T) {
	f := setupShared(t)
	ctx := t.Context()
	up, err := f.CreateMultipartUpload(ctx, "big/file", "video/mp4")
	if err != nil {
		t.Fatal(err)
	}
	part := func(n int, body string) connectors.CompletedPart {
		etag, err := f.UploadPart(ctx, "big/file", up.UploadID, n, strings.NewReader(body), int64(len(body)))
		if err != nil {
			t.Fatal(err)
		}
		return connectors.CompletedPart{PartNumber: n, ETag: `"` + etag + `"`}
	}
	two, stale, one := part(2, "-two"), part(1, "bad"), part(1, "one")
	if _, err := f.UploadPart(ctx, "big/file", up.UploadID, 3, strings.NewReader("abc"), 5); err == nil {
		t.Fatal("short part accepted")
	}
	_, err = f.UploadPart(ctx, "other", up.UploadID, 1, strings.NewReader("abc"), 3)
	f.fails(err, connectors.ErrNoSuchUpload)
	for _, bad := range [][]connectors.CompletedPart{{}, {two, one}, {{PartNumber: 2, ETag: stale.ETag}}, {{PartNumber: 1, ETag: "../../meta"}}} {
		_, err = f.CompleteMultipartUpload(ctx, "big/file", up.UploadID, bad)
		f.fails(err, connectors.ErrInvalidPart)
	}
	o, err := f.CompleteMultipartUpload(ctx, "big/file", up.UploadID, []connectors.CompletedPart{one, two})
	if err != nil {
		t.Fatal(err)
	}
	again, err := f.CompleteMultipartUpload(ctx, "big/file", up.UploadID, []connectors.CompletedPart{one, two})
	if err != nil || again.ID != o.ID || f.named("file") != 1 {
		t.Fatal("complete is not repeatable", err)
	}
	f.want("big/file", "one-two")
	if err := f.AbortMultipartUpload(ctx, "big/file", up.UploadID); err != nil {
		t.Fatal(err)
	}
	f.want("big/file", "one-two")
	f.fails(f.AbortMultipartUpload(ctx, "big/file", "../../etc"), connectors.ErrNoSuchUpload)
}

func TestS3BucketDestinations(t *testing.T) {
	f := setupShared(t)
	h := &s3GatewayHandler{app: f.app}
	f.api.Post("/:wsId/pools/buckets", h.CreateBucket)
	f.api.Get("/:wsId/pools/s3/buckets", h.ListBuckets)
	virtual, foreign := uuid.New(), uuid.New()
	f.exec("INSERT INTO virtual_pools(id,workspace_id,name) VALUES($1,$2,'v'),($3,$4,'v')", virtual, f.ws, foreign, f.other)
	name := func() string { return "b-" + uuid.NewString() }
	f.call("POST", "/buckets", fiber.Map{"name": name()}, 400, nil)
	for _, bad := range []string{"../docs", "docs//", "x\\y", "a/ /b", "a\tb"} {
		f.call("POST", "/buckets", fiber.Map{"name": name(), "storage_account_id": f.owner, "root_prefix": bad}, 400, nil)
	}
	f.call("POST", "/buckets", fiber.Map{"name": name(), "virtual_pool_id": virtual, "shared_pool_id": f.pool}, 400, nil)
	f.call("POST", "/buckets", fiber.Map{"name": name(), "virtual_pool_id": foreign}, 404, nil)
	f.callIn(f.other, "POST", "/buckets", fiber.Map{"name": name(), "shared_pool_id": f.pool}, 404, nil)
	f.call("POST", "/buckets", fiber.Map{"name": name(), "storage_account_id": f.owner, "virtual_pool_id": nil, "shared_pool_id": ""}, 201, nil)
	f.call("POST", "/buckets", fiber.Map{"name": name(), "virtual_pool_id": virtual}, 201, nil)
	if raw := f.call("POST", "/buckets", fiber.Map{"name": name(), "shared_pool_id": f.pool, "root_prefix": "s3/"}, 201, nil); !strings.Contains(raw, `"storage_account_id":null`) || !strings.Contains(raw, `"shared_pool_id":"`+f.pool.String()) {
		t.Fatal(raw)
	}
	if raw := f.call("GET", "/s3/buckets", nil, 200, nil); strings.Count(raw, `"virtual_pool_id":null`) != 2 {
		t.Fatal(raw)
	}
	open := GatewayPool(f.app)
	for _, b := range []models.S3Bucket{{VirtualPoolID: uuid.NullUUID{UUID: virtual, Valid: true}}, {SharedPoolID: uuid.NullUUID{UUID: f.pool, Valid: true}}} {
		b.WorkspaceID = f.poolFixture.ws
		if _, err := open(t.Context(), &b, f.uid); err != nil {
			t.Fatal(err)
		}
		b.WorkspaceID = f.other
		if _, err := open(t.Context(), &b, f.uid); !errors.Is(err, apperr.ErrNotFound) {
			t.Fatal("pool of another workspace opened", err)
		}
	}
	f.call("DELETE", "/"+f.pool.String(), nil, 409, nil)
	f.exec("DELETE FROM s3_buckets WHERE shared_pool_id=$1", f.pool)
	f.call("DELETE", "/"+f.pool.String(), nil, 200, nil)
	f.exec("DELETE FROM s3_buckets WHERE workspace_id=$1", f.ws)
}

// Expiring the listing needs a connection, so the folder lock must be gone by then.
func TestSharedPoolFolderReleasesLock(t *testing.T) {
	f := setupShared(t)
	root, srcs, err := f.open(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	db := f.uploads.db
	if _, err = db.Exec(`INSERT INTO storage_pool_folders(pool_id,folder_id,scanned_at,partial) VALUES($1,$2,now(),false)
 ON CONFLICT(pool_id,folder_id) DO UPDATE SET scanned_at=now()`, f.pool, root); err != nil {
		t.Fatal(err)
	}
	limit := db.Stats().MaxOpenConnections
	db.SetMaxOpenConns(1)
	defer db.SetMaxOpenConns(limit)
	if _, err = f.createFolder(t.Context(), root, srcs, "one connection"); err != nil {
		t.Fatal(err)
	}
	var expired bool
	if err = db.QueryRow(`SELECT scanned_at='epoch' FROM storage_pool_folders WHERE pool_id=$1 AND folder_id=$2`, f.pool, root).Scan(&expired); err != nil || !expired {
		t.Fatal("the listing was not expired", err)
	}
}
