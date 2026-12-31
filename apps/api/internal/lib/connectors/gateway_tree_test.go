package connectors

import (
	"context"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
	"sync"
	"testing"
)

// flatTree is a provider that lists one folder per call.
type flatTree struct {
	Connector
	folders map[string]ListPage
	fail    string
	reads   []string
}

func (f *flatTree) ListObjects(_ context.Context, prefix, _, _ string, _ int) (ListPage, error) {
	f.reads = append(f.reads, prefix)
	if prefix == f.fail {
		return ListPage{}, ErrDenied
	}
	return f.folders[prefix], nil
}

func tree(files ...string) *flatTree {
	f := &flatTree{folders: map[string]ListPage{}, fail: "none"}
	seen := map[string]bool{}
	for _, key := range files {
		dir := key[:strings.LastIndex(key, "/")+1]
		page := f.folders[dir]
		page.Objects = append([]Object{{Key: key, Size: 1}}, page.Objects...)
		f.folders[dir] = page
		for dir != "" && !seen[dir] {
			seen[dir] = true
			parent := dir[:strings.LastIndex(strings.TrimSuffix(dir, "/"), "/")+1]
			page := f.folders[parent]
			page.CommonPrefixes = append(page.CommonPrefixes, dir)
			f.folders[parent] = page
			dir = parent
		}
	}
	return f
}

func listTree(t *testing.T, ctx context.Context, conn Connector, prefix, delimiter, token string, limit int) (keys []string) {
	t.Helper()
	for range 100 {
		page, err := conn.ListObjects(ctx, prefix, delimiter, token, limit)
		if err != nil {
			t.Fatal(err)
		}
		if n := len(page.Objects) + len(page.CommonPrefixes); n > limit {
			t.Fatalf("%d entries on a page of %d", n, limit)
		}
		var part []string
		for _, o := range page.Objects {
			part = append(part, o.Key)
		}
		part = append(part, page.CommonPrefixes...)
		slices.Sort(part)
		keys = append(keys, part...)
		if !page.IsTruncated {
			return keys
		}
		token = page.NextContinuationToken
	}
	t.Fatal("listing does not end")
	return nil
}

func TestGatewayTreeOrderAndPages(t *testing.T) {
	// "a-b" and "a.txt" sort before "a/", "a0" after it.
	files := []string{"a-b/x", "a.txt", "a/b/c/deep", "a/b.txt", "a/z", "a0", "docs/ä b.txt", "z"}
	want := slices.Clone(files)
	slices.Sort(want)
	below := func(prefix string) (out []string) {
		for _, key := range want {
			if strings.HasPrefix(key, prefix) {
				out = append(out, key)
			}
		}
		return out
	}
	for _, limit := range []int{1, 2, 3, 1000} {
		conn := gatewayTree{tree(files...), &Registry{}, "acc"}
		for _, prefix := range []string{"", "a", "a/", "a/b", "a/b/", "docs/ä", "nope/", "nope"} {
			if got := listTree(t, t.Context(), conn, prefix, "", "", limit); !slices.Equal(got, below(prefix)) {
				t.Errorf("prefix %q limit %d: %q", prefix, limit, got)
			}
		}
		if got := listTree(t, t.Context(), conn, "", "/", "", limit); !slices.Equal(got, []string{"a-b/", "a.txt", "a/", "a0", "docs/", "z"}) {
			t.Errorf("limit %d grouped: %q", limit, got)
		}
		if got := listTree(t, t.Context(), conn, "a", "/", "", limit); !slices.Equal(got, []string{"a-b/", "a.txt", "a/", "a0"}) {
			t.Errorf("limit %d grouped with prefix: %q", limit, got)
		}
		for i, key := range want {
			if got := listTree(t, t.Context(), conn, "", "", AfterToken(conn, key), limit); !slices.Equal(got, want[i+1:]) {
				t.Errorf("after %q limit %d: %q", key, limit, got)
			}
		}
	}
	conn := gatewayTree{tree(files...), &Registry{}, "acc"}
	for _, prefix := range []string{"../", "a/../", "a//"} {
		if got := listTree(t, t.Context(), conn, prefix, "", "", 10); len(got) != 0 {
			t.Errorf("%q: %q", prefix, got)
		}
	}
}

// A sync client deletes what a listing does not show.
func TestGatewayTreeNeverHidesFailures(t *testing.T) {
	f := tree("a/1", "b/2", "c/3")
	f.fail = "b/"
	conn := gatewayTree{f, &Registry{}, "acc"}
	if page, err := conn.ListObjects(t.Context(), "", "", "", 1000); !errors.Is(err, ErrDenied) || len(page.Objects) != 0 {
		t.Fatal(page, err)
	}
	twins := tree("a/1")
	root := twins.folders[""]
	root.CommonPrefixes = append(root.CommonPrefixes, "a/")
	twins.folders[""] = root
	if _, err := (gatewayTree{twins, &Registry{}, "acc"}).ListObjects(t.Context(), "", "", "", 1000); !errors.Is(err, ErrAmbiguousPath) || !strings.Contains(err.Error(), `"a/"`) {
		t.Fatal(err)
	}
	// Only a continued listing may reuse a folder.
	f = tree("a/1", "a/2", "a/3")
	conn = gatewayTree{f, &Registry{}, "acc"}
	first, err := conn.ListObjects(t.Context(), "", "", "", 1)
	if err != nil {
		t.Fatal(err)
	}
	f.reads = nil
	if _, err = conn.ListObjects(t.Context(), "", "", first.NextContinuationToken, 1); err != nil || len(f.reads) != 0 {
		t.Fatal("continuation read again", f.reads, err)
	}
	f.folders["a/"] = ListPage{}
	if page, err := conn.ListObjects(t.Context(), "", "", "", 1); err != nil || len(page.Objects) != 0 {
		t.Fatal("a new listing was served from memory", page, err)
	}
}

func TestGatewayTreeLocalWrites(t *testing.T) {
	local, _ := setupLocal(t)
	conn := WithoutVirtualBlobs(gatewayTree{local, &Registry{StagingDir: t.TempDir()}, "acc"})
	ctx := t.Context()
	put := func(key, body string, size int64) error {
		_, err := conn.PutObject(ctx, key, strings.NewReader(body), size, "")
		return err
	}
	read := func(key string) string {
		body, _, err := conn.GetObject(ctx, key)
		if err != nil {
			return err.Error()
		}
		defer body.Close()
		data, _ := io.ReadAll(body)
		return string(data)
	}
	if err := put("new/folders/a b.txt", "one", 3); err != nil || read("new/folders/a b.txt") != "one" {
		t.Fatal(err)
	}
	for _, size := range []int64{2, 4} {
		if err := put("new/folders/a b.txt", "two", size); !errors.Is(err, io.ErrUnexpectedEOF) || read("new/folders/a b.txt") != "one" {
			t.Fatal("a broken upload replaced the file", size, err)
		}
	}
	for _, key := range []string{"", "a//b", "../x", "a/../b", "folder/", "/abs"} {
		if err := put(key, "x", 1); !errors.Is(err, ErrInvalidPath) {
			t.Error(key, err)
		}
	}
	if err := put("new/folders/a b.txt/below", "x", 1); err == nil {
		t.Error("a file became a folder")
	}

	// Parts arrive in any order and at the same time.
	up, err := conn.CreateMultipartUpload(ctx, "big/file", "")
	if err != nil {
		t.Fatal(err)
	}
	parts := make([]CompletedPart, 9)
	var wg sync.WaitGroup
	for i := range parts {
		wg.Go(func() {
			etag, err := conn.UploadPart(ctx, "big/file", up.UploadID, i+1, strings.NewReader(fmt.Sprint(i)), 1)
			if err != nil {
				t.Error(err)
			}
			parts[i] = CompletedPart{PartNumber: i + 1, ETag: etag}
		})
	}
	wg.Wait()
	if _, err := conn.CompleteMultipartUpload(ctx, "other", up.UploadID, parts); !errors.Is(err, ErrNoSuchUpload) {
		t.Fatal(err)
	}
	foreign := gatewayTree{local, conn.(blobGuard).Connector.(gatewayTree).reg, "someone else"}
	if _, err := foreign.CompleteMultipartUpload(ctx, "big/file", up.UploadID, parts); !errors.Is(err, ErrNoSuchUpload) {
		t.Fatal("another account completed the upload", err)
	}
	for range 4 { // clients repeat a Complete that takes long
		wg.Go(func() {
			if o, err := conn.CompleteMultipartUpload(ctx, "big/file", up.UploadID, parts); err != nil || o.Size != 9 {
				t.Error(o, err)
			}
		})
	}
	wg.Wait()
	if got := read("big/file"); got != "012345678" {
		t.Fatal(got)
	}

	files := conn.(blobGuard)
	if err := files.DeleteFile(ctx, "big"); !errors.Is(err, ErrMissing) || read("big/file") != "012345678" {
		t.Fatal("deleted a folder", err)
	}
	if err := files.DeleteFile(ctx, "big/file"); err != nil {
		t.Fatal(err)
	}
}

// A page of a new listing must not show a folder as an earlier listing saw it.
func TestGatewayTreeSeesChanges(t *testing.T) {
	reg := &Registry{}
	old := tree("a/1", "a/2", "b/1", "b/2", "b/4")
	conn := gatewayTree{old, reg, "acc"}
	listTree(t, t.Context(), conn, "", "", "", 2)
	now := []string{"a/1", "a/2", "b/1", "b/2", "b/3", "b/4"}
	old.folders = tree(now...).folders
	for _, limit := range []int{1, 2, 3, 4} {
		if got := listTree(t, t.Context(), conn, "", "", "", limit); !slices.Equal(got, now) {
			t.Errorf("limit %d: %q", limit, got)
		}
		old.folders = tree("a/1", "a/2", "b/1", "b/2", "b/4").folders
		listTree(t, t.Context(), conn, "", "", "", limit)
		old.folders = tree(now...).folders
		if got := listTree(t, t.Context(), conn, "", "", AfterToken(conn, "b/1"), limit); !slices.Equal(got, now[3:]) {
			t.Errorf("limit %d after b/1: %q", limit, got)
		}
	}
}
