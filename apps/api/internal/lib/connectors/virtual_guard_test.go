package connectors

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
)

const testBlob = "cloudrive-0198f3a2-1111-7222-8333-abcdefabcdef"

func TestIsVirtualBlob(t *testing.T) {
	if !IsVirtualBlob("cloudrive-" + uuid.NewString()) {
		t.Fatal("engine name not recognized")
	}
	for _, name := range []string{testBlob, "root/" + testBlob, testBlob + "/child", `root\` + testBlob, "/" + testBlob + "/", strings.ToUpper(testBlob), testBlob + ".", testBlob + " "} {
		if !IsVirtualBlob(name) {
			t.Error("missed", name)
		}
	}
	for _, name := range []string{"", "/", "cloudrive-", "cloudrive-notes.txt", testBlob + ".txt", testBlob + " (1)", "my-" + testBlob, testBlob[:len(testBlob)-1], testBlob + "0", strings.ReplaceAll(testBlob, "-", ""), testBlob + "\nx"} {
		if IsVirtualBlob(name) {
			t.Error("wrong match", name)
		}
	}
}

// treeConn has only the methods a test expects; any other call panics.
type treeConn struct {
	Connector
	pages map[string]ListPage // by prefix + token
	calls []string
}

func (c *treeConn) ListObjects(_ context.Context, prefix, _, token string, _ int) (ListPage, error) {
	c.calls = append(c.calls, prefix+token)
	return c.pages[prefix+token], nil
}

func (c *treeConn) DeleteObject(_ context.Context, key string) error {
	c.calls = append(c.calls, "delete "+key)
	return nil
}

func TestWithoutVirtualBlobs(t *testing.T) {
	inner := &treeConn{pages: map[string]ListPage{
		"":   {Objects: []Object{{Key: testBlob}}, CommonPrefixes: []string{testBlob + "/"}, IsTruncated: true, NextContinuationToken: "t1"},
		"t1": {Objects: []Object{{Key: testBlob}, {Key: "a.txt"}}, CommonPrefixes: []string{testBlob + "/", "docs/"}, FolderObjects: []Object{{ID: "blob"}, {ID: "docs"}}, IsTruncated: true, NextContinuationToken: "t2"},
	}}
	conn, ctx := WithoutVirtualBlobs(inner), t.Context()
	page, err := conn.ListObjects(ctx, "", "/", "", 10)
	if err != nil || len(page.Objects) != 1 || page.Objects[0].Key != "a.txt" || !slices.Equal(page.CommonPrefixes, []string{"docs/"}) ||
		len(page.FolderObjects) != 1 || page.FolderObjects[0].ID != "docs" || page.NextContinuationToken != "t2" || !page.IsTruncated {
		t.Fatal(page, err)
	}
	inner.calls = nil
	key := "root/" + testBlob
	_, put := conn.PutObject(ctx, key, nil, 0, "")
	_, _, get := conn.GetObject(ctx, key)
	_, stat := conn.StatObject(ctx, key)
	_, create := conn.CreateMultipartUpload(ctx, key, "")
	_, part := conn.UploadPart(ctx, key, "id", 1, nil, 0)
	_, complete := conn.CompleteMultipartUpload(ctx, key, "id", nil)
	for i, err := range []error{put, get, stat, conn.DeleteObject(ctx, key), create, part, complete, conn.AbortMultipartUpload(ctx, key, "id")} {
		if !errors.Is(err, ErrVirtualBlob) || !errors.Is(err, ErrDenied) {
			t.Error(i, err)
		}
	}
	if len(inner.calls) != 0 || conn.DeleteObject(ctx, "a.txt") != nil || !slices.Equal(inner.calls, []string{"delete a.txt"}) {
		t.Fatal(inner.calls)
	}
}

func TestRefuseBlobTree(t *testing.T) {
	c := &treeConn{pages: map[string]ListPage{
		"a/":       {CommonPrefixes: []string{"a/b/"}, IsTruncated: true, NextContinuationToken: "2"},
		"a/2":      {Objects: []Object{{Key: "a/x"}}},
		"a/b/":     {Objects: []Object{{Key: "a/b/" + testBlob}}},
		"clean/":   {CommonPrefixes: []string{"clean/c/"}},
		"clean/c/": {Objects: []Object{{Key: "clean/c/y"}}},
	}}
	if err := refuseBlobTree(t.Context(), c, "a"); !errors.Is(err, ErrVirtualBlob) {
		t.Fatal(err)
	}
	if err := refuseBlobTree(t.Context(), c, "clean/"); err != nil {
		t.Fatal(err)
	}
}

// The client sends a harmless name with the ID of a blob. Google knows better.
func TestGoogleBlobByID(t *testing.T) {
	blob := fmt.Sprintf(`{"id":"blob","name":%q,"mimeType":"text/plain","parents":["scope"],"trashed":%%t,"ownedByMe":true,"capabilities":{"canTrash":true,"canDelete":true,"canRename":true,"canUntrash":true,"canCopy":true,"canMoveItemWithinDrive":true,"canListChildren":true,"canDownload":true,"canReadRevisions":true}}`, testBlob)
	trashed := false
	ctx, c := metadataTest("scope", func(r *http.Request) (*http.Response, error) {
		if r.Method != "GET" {
			t.Fatal("changed a blob: ", r.Method, r.URL)
		}
		switch r.URL.Path {
		case "/drive/v3/files/scope":
			return driveReply(200, `{"id":"scope","name":"root","mimeType":"application/vnd.google-apps.folder","trashed":false,"capabilities":{"canListChildren":true,"canAddChildren":true}}`)
		case "/drive/v3/files/blob":
			return driveReply(200, fmt.Sprintf(blob, trashed))
		case "/drive/v3/files":
			return driveReply(200, `{"files":[`+fmt.Sprintf(blob, false)+`,{"id":"ok","name":"ok.txt","mimeType":"text/plain","parents":["scope"],"trashed":false}]}`)
		}
		t.Fatal(r.URL)
		return nil, nil
	})
	for _, action := range []string{"trash", "rename", "move", "star", "copy", "duplicate", "shortcut", "restore", "delete"} {
		trashed = action == "restore" || action == "delete"
		if err := c.Change701(ctx, nil, File701Change{ID: "blob", Key: testBlob, Action: action, Name: "x", Confirm: "blob"}); !errors.Is(err, ErrVirtualBlob) {
			t.Error(action, err)
		}
	}
	trashed = false
	if _, _, err := c.ReadFile(ctx, "blob", true); !errors.Is(err, ErrVirtualBlob) {
		t.Error("public link", err)
	}
	if _, _, err := c.Drive(ctx, DriveOperation{Action: "download", ID: "blob", Key: "harmless.txt", ReadPath: "blob"}); !errors.Is(err, ErrVirtualBlob) {
		t.Error("read path", err)
	}
	if _, err := c.GoogleAccess703(ctx, "change", Access703Request{ID: "blob", Action: "trash", Confirm: testBlob, Parent: "scope"}, "owner"); !errors.Is(err, ErrVirtualBlob) {
		t.Error("access", err)
	}
	for _, op := range []string{"item", "revisions", "export", "restore"} {
		if _, err := c.Tools704(ctx, []byte(`{"root_folder_id":"scope"}`), op, Tools704Request{ID: "blob"}); !errors.Is(err, ErrVirtualBlob) {
			t.Error("tools", op, err)
		}
	}
	for _, view := range []string{"recent", "search", "starred"} {
		page, err := c.Metadata(ctx, view, "cloudrive", "")
		if err != nil || len(page.Items) != 1 || page.Items[0].ID != "ok" {
			t.Error(view, page.Items, err)
		}
	}
	page, err := c.Children701(ctx, []byte(`{"root_folder_id":"scope"}`), "", "", "")
	if err != nil || page.Partial || len(page.Items) != 1 || page.Items[0].ID != "ok" {
		t.Error("children", page, err)
	}
}

// A second account can have its root, and so its blobs, below a visible folder.
func TestGoogleFolderWithBlobs(t *testing.T) {
	for _, tc := range []struct {
		name, folder, action string
		want                 error
	}{{"parent", "mid", "trash", ErrVirtualBlob}, {"ancestor", "top", "trash", ErrVirtualBlob}, {"other", "other", "trash", nil}} {
		t.Run(tc.name, func(t *testing.T) {
			parents := map[string]string{"top": "scope", "mid": "top", "other": "scope"}
			writes := 0
			ctx, c := metadataTest("scope", func(r *http.Request) (*http.Response, error) {
				id := strings.TrimPrefix(r.URL.Path, "/drive/v3/files/")
				switch {
				case r.Method != "GET":
					writes++
					return driveReply(200, "{}")
				case id == "scope":
					return driveReply(200, `{"id":"scope","mimeType":"application/vnd.google-apps.folder","trashed":false,"capabilities":{"canListChildren":true}}`)
				case parents[id] != "":
					return driveReply(200, fmt.Sprintf(`{"id":%q,"name":%q,"mimeType":"application/vnd.google-apps.folder","parents":[%q],"trashed":false,"capabilities":{"canListChildren":true,"canTrash":true}}`, id, id, parents[id]))
				}
				if strings.Contains(r.URL.Query().Get("q"), "not 'mid' in parents") {
					return driveReply(200, `{"files":[]}`)
				}
				return driveReply(200, fmt.Sprintf(`{"nextPageToken":"more","files":[{"id":"b","name":%q,"parents":["mid"]}]}`, testBlob))
			})
			key := map[string]string{"mid": "top/mid", "top": "top", "other": "other"}[tc.folder]
			err := c.Change701(ctx, nil, File701Change{ID: tc.folder, Key: key, Action: tc.action, Confirm: tc.folder})
			if !errors.Is(err, tc.want) || (writes == 1) != (tc.want == nil) {
				t.Fatal(err, writes)
			}
		})
	}
}
