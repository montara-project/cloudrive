package handlers

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"

	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

func TestVirtualEngineFilePostgres(t *testing.T) {
	f := setupEngine(t)
	ctx := t.Context()
	first := f.write("a/b.txt", "one")
	if first.ETag != "f97c5d29941bfb1b2fdab0874906ab82" || f.text("a/b.txt") != "one" {
		t.Fatal(first)
	}
	second := f.write("a/b.txt", "second")
	if second.ID == first.ID || f.text("a/b.txt") != "second" {
		t.Fatal("not replaced")
	}
	f.settled(1)
	f.write("empty", "")
	if f.text("empty") != "" {
		t.Fatal("empty file")
	}
	f.settled(1)
	o, err := f.StatObject(ctx, "a/b.txt")
	if err != nil || o.Size != 6 || o.ContentType != "text/plain" || o.ID != second.ID || o.LastModified.IsZero() {
		t.Fatal(o, err)
	}
	for _, key := range []string{"a/b.txt", "empty"} {
		if err := f.DeleteObject(ctx, key); err != nil {
			t.Fatal(err)
		}
		wantError(t, f.DeleteObject(ctx, key), connectors.ErrMissing)
		_, _, err = f.GetObject(ctx, key)
		wantError(t, err, connectors.ErrMissing)
	}
	f.settled(0)
	for _, key := range []string{"", "a\x00b", "a\nb", "\xff", strings.Repeat("x", 1025)} {
		_, err := f.PutObject(ctx, key, strings.NewReader("x"), 1, "")
		wantError(t, err, connectors.ErrInvalidPath)
	}
	_, err = VirtualConnector(ctx, f.placeFixture.app, f.other, f.virtualEngine.pool)
	wantError(t, err, apperr.ErrNotFound)
}

func TestVirtualEngineFaultsPostgres(t *testing.T) {
	broken := errors.New("connection reset")
	type answer struct {
		err    error
		stored bool
	}
	for name, tc := range map[string]struct {
		op       string
		answer   answer
		body     func(string) io.Reader
		size     int64
		want     error
		failover bool
		pending  int64 // blobs that wait for a later deletion
	}{
		"refused before the body": {op: "start", answer: answer{connectors.ErrGoogleQuota, false}, body: plainReader, failover: true},
		"refused after the body":  {op: "put", answer: answer{connectors.ErrGoogleQuota, false}, failover: true},
		"refused, no replay":      {op: "put", answer: answer{connectors.ErrGoogleQuota, false}, body: plainReader, want: connectors.ErrGoogleQuota},
		"answer lost, stored":     {op: "put", answer: answer{broken, true}},
		"answer lost, not stored": {op: "put", answer: answer{broken, false}, want: connectors.ErrPoolUnavailable, pending: 1},
		"read back fails":         {op: "get", answer: answer{broken, true}, want: connectors.ErrPoolUnavailable, pending: 1},
		"body too short":          {size: 9, want: io.ErrUnexpectedEOF, pending: 1},
		"body too long":           {size: 2, want: io.ErrUnexpectedEOF, pending: 1},
		"negative size":           {size: -1, want: connectors.ErrInvalidPath},
	} {
		t.Run(name, func(t *testing.T) {
			f := setupEngine(t)
			f.write("k", "old")
			f.fail(func(op string, account uuid.UUID) (error, bool) {
				if op == tc.op && account == f.owner {
					return tc.answer.err, tc.answer.stored
				}
				return nil, true
			})
			body := io.Reader(strings.NewReader("fresh"))
			if tc.body != nil {
				body = tc.body("fresh")
			}
			_, err := f.PutObject(t.Context(), "k", body, cmp.Or(tc.size, 5), "")
			f.fail(nil)
			wantError(t, err, tc.want)
			want := "fresh"
			if tc.want != nil {
				want = "old"
			}
			if got := f.text("k"); got != want {
				t.Fatalf("content %q", got)
			}
			if n := f.count("SELECT count(*) FROM virtual_blobs WHERE pool_id=$1 AND state='deleting'", f.virtualEngine.pool); n != tc.pending {
				t.Fatalf("%d pending deletions", n)
			}
			if tc.failover != (len(f.store.files[f.solo]) == 1) {
				t.Fatal("failover", f.store.files)
			}
			for range virtualMissing { // "not found" must repeat before it counts
				f.removeDue()
			}
			f.settled(1)
		})
	}
}

func plainReader(s string) io.Reader { return io.MultiReader(strings.NewReader(s)) }

func TestVirtualEngineCorruptPostgres(t *testing.T) {
	f := setupEngine(t)
	f.write("k", "old")
	f.fail(func(op string, _ uuid.UUID) (error, bool) {
		if op == "get" { // the provider changed the bytes after it confirmed them
			f.store.mu.Lock()
			defer f.store.mu.Unlock()
			for name, raw := range f.store.files[f.owner] {
				if string(raw) == "fresh" {
					f.store.files[f.owner][name] = []byte("frosh")
				}
			}
		}
		return nil, true
	})
	_, err := f.PutObject(t.Context(), "k", strings.NewReader("fresh"), 5, "")
	wantError(t, err, connectors.ErrPoolUnavailable)
	if f.text("k") != "old" {
		t.Fatal("corrupt upload was linked")
	}
}

func TestVirtualEngineCreatePostgres(t *testing.T) {
	f := setupEngine(t)
	ctx := t.Context()
	token := uuid.NewString()
	create := func(token string) (connectors.Object, error) {
		return f.CreateObject(ctx, "k", strings.NewReader("new"), 3, "", token)
	}
	first, err := create(token)
	if err != nil {
		t.Fatal(err)
	}
	again, err := f.CreateObject(ctx, "k", nil, 3, "", token)
	if err != nil || again.ID != first.ID {
		t.Fatal(again, err)
	}
	for _, other := range []string{"", uuid.NewString()} {
		_, err = create(other)
		wantError(t, err, connectors.ErrCollision)
	}
	f.write("k", "changed")
	_, err = create(token)
	wantError(t, err, connectors.ErrCollision)
	if f.text("k") != "changed" {
		t.Fatal("create replaced a file")
	}
	f.settled(1)

	// Many writers of one key: one create wins, one version stays, no leftovers.
	var wg sync.WaitGroup
	var mu sync.Mutex
	won := 0
	for i := range 6 {
		wg.Go(func() {
			_, err := f.CreateObject(ctx, "race", strings.NewReader("x"), 1, "", uuid.NewString())
			mu.Lock()
			defer mu.Unlock()
			if err == nil {
				won++
			} else if !errors.Is(err, connectors.ErrCollision) {
				t.Error(err)
			}
		})
		wg.Go(func() {
			if _, err := f.PutObject(ctx, "put", strings.NewReader(fmt.Sprint(i)), 1, ""); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	if won != 1 || len(f.text("put")) != 1 {
		t.Fatal("winners", won)
	}
	f.settled(3)
}

func TestVirtualEngineListPostgres(t *testing.T) {
	f := setupEngine(t)
	ctx := t.Context()
	keys := []string{"a", "a/", "a/1", "a/2", "a/b/1", "a/b/2", "a0", "a%b", "a_b", "axb", "B", "é/1", "é/2", "z/1", "\uD7FF/x", "\U0010FFFF/x"}
	for _, key := range keys {
		f.write(key, "")
	}
	slices.Sort(keys)
	for _, prefix := range []string{"", "a", "a/", "a/b", "a%", "a_", "é", "none", "\uD7FF", "\U0010FFFF"} {
		for _, delimiter := range []string{"", "/"} {
			var want []string
			for _, key := range keys {
				if !strings.HasPrefix(key, prefix) {
					continue
				}
				if i := strings.Index(key[len(prefix):], "/"); i >= 0 && delimiter != "" {
					key = key[:len(prefix)+i+1] + "|"
				}
				if !slices.Contains(want, key) {
					want = append(want, key)
				}
			}
			for limit := 1; limit < 20; limit += 3 {
				var got []string
				token := ""
				for {
					page, err := f.ListObjects(ctx, prefix, delimiter, token, limit)
					if err != nil || len(page.Objects)+len(page.CommonPrefixes) > limit {
						t.Fatal(page, err)
					}
					for _, o := range page.Objects {
						got = append(got, o.Key)
					}
					for _, p := range page.CommonPrefixes {
						got = append(got, p+"|")
					}
					if token = page.NextContinuationToken; page.IsTruncated != (token != "") {
						t.Fatal(page)
					}
					if token == "" {
						break
					}
				}
				slices.Sort(got)
				slices.Sort(want)
				if !slices.Equal(got, want) {
					t.Fatalf("prefix %q delimiter %q limit %d: got %q want %q", prefix, delimiter, limit, got, want)
				}
			}
		}
	}
	_, err := f.ListObjects(ctx, "", "-", "", 1)
	wantError(t, err, connectors.ErrInvalidPath)
	_, err = f.ListObjects(ctx, "", "", "?", 1)
	wantError(t, err, connectors.ErrInvalidPath)
}

func TestVirtualEngineMultipartPostgres(t *testing.T) {
	f := setupEngine(t)
	ctx := t.Context()
	f.write("big", "old")
	info, err := f.CreateMultipartUpload(ctx, "big", "video/mp4")
	if err != nil {
		t.Fatal(err)
	}
	part := func(n int, s string) connectors.CompletedPart {
		t.Helper()
		f.restart() // no state may live in the process
		etag, err := f.UploadPart(ctx, "big", info.UploadID, n, strings.NewReader(s), int64(len(s)))
		if err != nil {
			t.Fatal(err)
		}
		return connectors.CompletedPart{PartNumber: n, ETag: `"` + etag + `"`}
	}
	three, stale := part(3, "three"), part(1, "wrong")
	part(7, "unused")
	one := part(1, "one-")
	if f.text("big") != "old" {
		t.Fatal("visible before Complete")
	}
	for _, parts := range [][]connectors.CompletedPart{nil, {stale, three}, {three, one}, {one, one}, {one, {PartNumber: 2, ETag: one.ETag}}} {
		_, err = f.CompleteMultipartUpload(ctx, "big", info.UploadID, parts)
		wantError(t, err, connectors.ErrInvalidPath)
	}
	_, err = f.CompleteMultipartUpload(ctx, "other", info.UploadID, []connectors.CompletedPart{one, three})
	wantError(t, err, connectors.ErrMissing)
	o, err := f.CompleteMultipartUpload(ctx, "big", info.UploadID, []connectors.CompletedPart{one, three})
	if err != nil || o.Size != 9 || !strings.HasSuffix(o.ETag, "-2") || f.text("big") != "one-three" {
		t.Fatal(o, err)
	}
	f.settled(2)
	again, err := f.CompleteMultipartUpload(ctx, "big", info.UploadID, []connectors.CompletedPart{one, three})
	if err != nil || again.ID != o.ID || again.ETag != o.ETag || again.Size != o.Size {
		t.Fatal(again, err)
	}
	_, err = f.UploadPart(ctx, "big", info.UploadID, 1, strings.NewReader("x"), 1)
	wantError(t, err, connectors.ErrMissing)
	wantError(t, f.AbortMultipartUpload(ctx, "big", info.UploadID), connectors.ErrMissing)
	if stat, err := f.StatObject(ctx, "big"); err != nil || stat.ContentType != "video/mp4" {
		t.Fatal(stat, err)
	}

	if info, err = f.CreateMultipartUpload(ctx, "big", ""); err != nil {
		t.Fatal(err)
	}
	part(1, "x")
	if err = f.AbortMultipartUpload(ctx, "big", info.UploadID); err != nil {
		t.Fatal(err)
	}
	f.settled(2)

	// An abandoned upload frees its parts. The completed one is only forgotten.
	if info, err = f.CreateMultipartUpload(ctx, "big", ""); err != nil {
		t.Fatal(err)
	}
	part(1, "x")
	f.exec("UPDATE virtual_uploads SET expires_at=now()-interval '1 second' WHERE pool_id=$1", f.virtualEngine.pool)
	_, err = f.CompleteMultipartUpload(ctx, "big", info.UploadID, []connectors.CompletedPart{one})
	wantError(t, err, connectors.ErrMissing)
	if err = sweepVirtual(ctx, f.placeFixture.app); err != nil {
		t.Fatal(err)
	}
	if n := f.count("SELECT count(*) FROM virtual_uploads WHERE pool_id=$1", f.virtualEngine.pool); n != 0 {
		t.Fatal("uploads left", n)
	}
	f.removeDue()
	f.settled(2)
	if f.text("big") != "one-three" {
		t.Fatal("content changed")
	}
	f.store.mu.Lock() // a shortened part must not join the next one
	for name, raw := range f.store.files[f.owner] {
		if string(raw) == "one-" {
			f.store.files[f.owner][name] = raw[:2]
		}
	}
	f.store.mu.Unlock()
	r, _, err := f.GetObject(ctx, "big")
	if err != nil {
		t.Fatal(err)
	}
	_, err = io.ReadAll(r)
	wantError(t, err, io.ErrUnexpectedEOF)
}

func TestVirtualEngineCleanupPostgres(t *testing.T) {
	f := setupEngine(t)
	ctx := t.Context()
	f.write("k", "one")
	f.fail(func(op string, _ uuid.UUID) (error, bool) {
		if op == "delete" || op == "get" {
			return errors.New("offline"), true
		}
		return nil, true
	})
	_, _, err := f.GetObject(ctx, "k") // offline is not deleted
	if !errors.Is(err, connectors.ErrPoolUnavailable) || errors.Is(err, connectors.ErrMissing) {
		t.Fatal(err)
	}
	if err = f.DeleteObject(ctx, "k"); err != nil {
		t.Fatal(err)
	}
	pending := func(n int64) {
		t.Helper()
		if got := f.count("SELECT count(*) FROM virtual_blobs WHERE pool_id=$1 AND state='deleting'", f.virtualEngine.pool); got != n {
			t.Fatalf("%d pending, want %d", got, n)
		}
	}
	pending(1)
	f.fail(nil)
	// An account that points at other storage is not touched and proves nothing.
	f.moved = true
	for range virtualMissing + 1 {
		f.removeDue()
	}
	pending(1)
	f.moved = false
	f.removeDue()
	f.settled(0)

	// A crash between the upload and the commit.
	id, _, err := f.virtualEngine.store(ctx, strings.NewReader("lost"), virtualUpload{key: "k", size: 4})
	if err != nil {
		t.Fatal(err)
	}
	if err = sweepVirtual(ctx, f.placeFixture.app); err != nil {
		t.Fatal(err)
	}
	pending(0) // still within its lease
	f.due()
	if err = sweepVirtual(ctx, f.placeFixture.app); err != nil {
		t.Fatal(err)
	}
	pending(1)
	err = virtualLinked(f.db.Exec("UPDATE virtual_blobs SET state='stored' WHERE id=$1 AND state='writing'", id))
	wantError(t, err, errVirtualLost)
	f.removeDue()
	f.settled(0)

	// Used members and pools cannot be removed.
	f.write("k", "two")
	// After a lost commit answer the engine gives up a blob that may be linked.
	ids, err := virtualIDs(f.db.Query("SELECT id FROM virtual_blobs WHERE pool_id=$1", f.virtualEngine.pool))
	if err != nil || len(ids) != 1 || len(f.discard(ctx, ids[0], 0)) != 0 || f.drop(ctx, ids[0]) == nil || f.text("k") != "two" {
		t.Fatal("a linked blob was given up", ids, err)
	}
	for _, q := range []string{"DELETE FROM virtual_pool_members WHERE pool_id=$1", "DELETE FROM virtual_pools WHERE id=$1"} {
		if _, err := f.db.Exec(q, f.virtualEngine.pool); err == nil || !strings.Contains(err.Error(), "23503") {
			t.Fatal(q, err)
		}
	}
}

// A replaced file loses its old bytes while another request is about to read it.
func TestVirtualEngineReplacedReadPostgres(t *testing.T) {
	f := setupEngine(t)
	f.write("k", "old")
	open, raced := f.open, false
	f.open = func(ctx context.Context, account uuid.UUID) (virtualTarget, error) {
		if !raced {
			raced = true
			f.write("k", "newer")
		}
		return open(ctx, account)
	}
	if got := f.text("k"); got != "newer" {
		t.Fatal(got)
	}
}

// The same through the real connector, registry and quota of local storage.
func TestVirtualEngineLocalPostgres(t *testing.T) {
	f := setupEngine(t)
	root := t.TempDir()
	t.Setenv("LOCAL_STORAGE_ROOT", root)
	if err := os.Mkdir(filepath.Join(root, "disk"), 0700); err != nil {
		t.Fatal(err)
	}
	f.exec(`INSERT INTO providers(name,slug,protocol,is_active) SELECT 'Local','local','local',true WHERE NOT EXISTS(SELECT FROM providers WHERE slug='local')`)
	f.exec("UPDATE storage_accounts SET provider_id=(SELECT id FROM providers WHERE slug='local'),external_account_id='disk' WHERE id=$1", f.owner)
	f.placeFixture.app.Connectors = &connectors.Registry{Credentials: func(context.Context, uuid.UUID) ([]byte, error) {
		return []byte(`{"subfolder":"disk"}`), nil
	}}
	f.virtualEngine = newVirtualEngine(f.placeFixture.app, f.ws, f.placeFixture.pool)
	f.write("deep/er/k.txt", "one")
	f.write("deep/er/k.txt", "two")
	files, err := os.ReadDir(filepath.Join(root, "disk"))
	if err != nil || len(files) != 1 || !connectors.IsVirtualBlob(files[0].Name()) || f.text("deep/er/k.txt") != "two" {
		t.Fatal(files, err)
	}
	if err = f.DeleteObject(t.Context(), "deep/er/k.txt"); err != nil {
		t.Fatal(err)
	}
	if files, _ = os.ReadDir(filepath.Join(root, "disk")); len(files) != 0 {
		t.Fatal(files)
	}
}
