package connectors

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"slices"
	"testing"
)

func folderFile(c Connector, n MoverNode) *MoverFile {
	f := &MoverFile{Key: "folder", Source: c, Node: n, Move: true, Authorize: func(context.Context) error { return nil }}
	f.SaveProof = func(_ context.Context, p []byte) error { f.Proof = bytes.Clone(p); return nil }
	return f
}

func TestMoverFolders(t *testing.T) {
	e := newMoverEnv(t, "google", "s3", 20)
	b2 := newMoverEnv(t, "google", "b2", 20)
	for name, c := range map[string]struct {
		*moverEnv
		conn   Connector
		parent MoverRef
	}{"google": {e, e.src, MoverRef{ID: "dir"}}, "s3": {e, e.d, MoverRef{Key: "target"}}, "b2": {b2, b2.d, MoverRef{Key: "target"}}} {
		t.Run(name, func(t *testing.T) {
			first, err := MoverFolder(c.ctx, c.conn, c.parent, "Q1: plan", "k1")
			if err != nil {
				t.Fatal(err)
			}
			again, err := MoverFolder(c.ctx, c.conn, c.parent, "Q1: plan", "k1")
			if err != nil || again.Ref != first.Ref {
				t.Fatal("replay made another folder", err)
			}
			if _, err = MoverFolder(c.ctx, c.conn, c.parent, "Q1: plan", "k2"); !errors.Is(err, ErrCollision) {
				t.Fatal(err)
			}
			page, err := MoverList(c.ctx, c.conn, c.parent, "")
			if err != nil || len(page.Items) != 1 || !page.Items[0].Folder || page.Items[0].Version != first.Version {
				t.Fatal(page, err)
			}
			inner, err := MoverFolder(c.ctx, c.conn, first.Ref, "inner", "k3")
			if err != nil {
				t.Fatal(err)
			}
			outer, below := folderFile(c.conn, first), folderFile(c.conn, inner)
			if err = MoverTrashFolder(c.ctx, *outer); err == nil {
				t.Fatal("trashed a folder that has content")
			}
			for range 2 {
				if err = MoverTrashFolder(c.ctx, *below); err != nil {
					t.Fatal(err)
				}
			}
			if err = MoverTrashFolder(c.ctx, *outer); err != nil {
				t.Fatal(err)
			}
			// Undo starts at the top.
			for _, f := range []*MoverFile{outer, below, below} {
				if err = MoverRestore(c.ctx, *f); err != nil {
					t.Fatal("restore", err)
				}
				if n, err := MoverStat(c.ctx, c.conn, f.Node.Ref); err != nil || !n.Folder || n.Version != f.Node.Version {
					t.Fatal(n, err)
				}
			}
			if err = MoverTrashFolder(c.ctx, *folderFile(c.conn, MoverNode{Folder: true})); err == nil {
				t.Fatal("trashed the root")
			}
		})
	}
}

func TestMoverListAndCompare(t *testing.T) {
	e := newMoverEnv(t, "google", "s3", 20)
	e.s3.put("root/a//b", nil, nil)
	e.s3.put("root/Q1: plan.txt", []byte("x"), nil)
	e.drive.add("slash", "home", "a/b", "text/plain", "x")
	page, err := MoverList(e.ctx, e.d, MoverRef{Key: "a"}, "")
	if err != nil || len(page.Items) != 1 || page.Items[0].Unsupported != "bad_name" {
		t.Fatal(page, err)
	}
	if n, err := MoverStat(e.ctx, e.d, MoverRef{Key: "Q1: plan.txt"}); err != nil || n.Unsupported != "" {
		t.Fatal(n, err)
	}
	page, err = MoverList(e.ctx, e.src, MoverRef{}, "")
	i := slices.IndexFunc(page.Items, func(n MoverNode) bool { return n.Name == "a/b" })
	if err != nil || i < 0 || page.Items[i].Unsupported != "bad_name" {
		t.Fatal(page, err)
	}
	if _, err = MoverStat(e.ctx, e.d, MoverRef{Key: "../other"}); !errors.Is(err, ErrInvalidPath) {
		t.Fatal(err)
	}
	file := func(sum string, size int64) MoverNode { return MoverNode{Size: size, Checksum: sum} }
	for _, tc := range []struct {
		a, b MoverNode
		want string
	}{
		{file("md5:x", 1), file("etag:x", 1), "same"}, {file("md5:x", 1), file("md5:y", 1), "different"},
		{file("md5:x", 1), file("etag:y-2", 1), "unknown"}, {file("md5:x", 1), file("md5:x", 2), "different"},
		{file("", 1), file("", 1), "unknown"}, {MoverNode{Folder: true}, file("", 1), "different"},
	} {
		if got := MoverCompare(tc.a, tc.b); got != tc.want {
			t.Fatal(tc, got)
		}
	}
}

func TestMoverKeepsS3Metadata(t *testing.T) {
	e := newMoverEnv(t, "s3", "s3", 20)
	e.s3.current("root/in.bin").header = http.Header{"Content-Type": {"text/css"}, "Content-Encoding": {"gzip"}, "Cache-Control": {"no-cache"}, "X-Amz-Meta-Note": {"kept"}}
	if _, err := MoverCopy(e.ctx, e.MoverFile); err != nil {
		t.Fatal(err)
	}
	v := e.s3.current("root/target/out.bin")
	for k, want := range map[string]string{"Content-Type": "text/css", "Content-Encoding": "gzip", "Cache-Control": "no-cache", "X-Amz-Meta-Note": "kept", "X-Amz-Meta-Cloudrive-Transfer": "key-1"} {
		if v.header.Get(k) != want {
			t.Fatal(k, v.header.Get(k))
		}
	}
	if !bytes.Equal(v.data, e.s3.current("root/in.bin").data) {
		t.Fatal("content")
	}
}

func TestMoverConditionalDeleteProviders(t *testing.T) {
	for endpoint, want := range map[string]bool{"s3.amazonaws.com": true, "s3.eu-west-1.amazonaws.com": true, "s3.us-west-004.backblazeb2.com": false, "127.0.0.1:9000": false, "s3.amazonaws.com.example.test": false} {
		c, err := newS3Connector(AccountInput{AllowPrivateEndpoints: true}, Credentials{"access_key_id": "test", "secret_access_key": "test", "endpoint": endpoint, "bucket": "bucket"})
		if err != nil || moverAmazon(c) != want {
			t.Fatal(endpoint, err)
		}
	}
}
