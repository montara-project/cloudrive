package connectors

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestBrowseGoogleTrail(t *testing.T) {
	var revoked bool
	ctx, c := metadataTest("root", func(r *http.Request) (*http.Response, error) {
		if r.Method != "GET" {
			t.Fatal("write")
		}
		id := strings.TrimPrefix(r.URL.Path, "/drive/v3/files/")
		q := r.URL.Query()
		if id == "root" {
			return driveReply(200, `{"id":"actual"}`)
		}
		if id == "alias" {
			return driveReply(200, `{"id":"alias","parents":["actual"],"trashed":false,"name":"Alias","mimeType":"application/vnd.google-apps.shortcut","shortcutDetails":{"targetId":"external","targetResourceKey":"fixture"}}`)
		}
		if id == "external" || id == "doc" || q.Get("q") != "" && !strings.Contains(q.Get("q"), "shared") {
			if key := r.Header.Get("X-Goog-Drive-Resource-Keys"); key != "external/fixture" && !(id == "doc" && key == "doc/fixture") {
				t.Fatal("missing key")
			}
		}
		switch id {
		case "external":
			if revoked {
				return driveReply(403, "")
			}
			return driveReply(200, `{"id":"external","sharedWithMeTime":"2026-01-01T00:00:00Z","name":"Real","mimeType":"application/vnd.google-apps.folder","trashed":false}`)
		case "shared":
			return driveReply(200, `{"id":"shared","name":"Direct","mimeType":"application/vnd.google-apps.folder","sharedWithMeTime":"2026-01-01T00:00:00Z","trashed":false}`)
		case "doc":
			if q.Get("alt") == "media" {
				return driveReply(200, "sample")
			}
			return driveReply(200, `{"id":"doc","sharedWithMeTime":"2026-01-01T00:00:00Z","parents":["external"],"trashed":false,"name":"same.txt","mimeType":"text/plain","size":"6"}`)
		case "nested":
			return driveReply(200, `{"id":"nested","parents":["external"],"trashed":false,"name":"nested","mimeType":"application/vnd.google-apps.folder"}`)
		case "loop":
			return driveReply(200, `{"id":"loop","parents":["nested"],"trashed":false,"name":"loop","mimeType":"application/vnd.google-apps.shortcut","shortcutDetails":{"targetId":"external"}}`)
		case "fileShortcut":
			return driveReply(200, `{"id":"fileShortcut","parents":["actual"],"trashed":false,"mimeType":"application/vnd.google-apps.shortcut","shortcutDetails":{"targetId":"doc","targetResourceKey":"fixture"}}`)
		}
		if q.Get("q") != "" {
			if !strings.Contains(q.Get("fields"), "shortcutDetails") || q.Get("supportsAllDrives") != "true" {
				t.Fatal(q)
			}
			parent := strings.Split(q.Get("q"), "'")[1]
			return driveReply(200, fmt.Sprintf(`{"files":[{"id":"doc","name":"same.txt","parents":["%[1]s"]},{"id":"other","name":"same.txt","parents":["%[1]s"]},{"id":"foreign","parents":["unrelated"]}],"nextPageToken":"more"}`, parent))
		}
		return driveReply(404, "")
	})
	for _, path := range []string{"alias", "alias.nested", "shared"} {
		page, err := c.Metadata(ctx, "browse", path, "")
		if err != nil || !page.Partial || len(page.Items) != 2 || page.Items[0].ID == page.Items[1].ID || page.Next != "more" || len(page.Breadcrumbs) != strings.Count(path, ".")+1 {
			t.Fatal(path, page, err)
		}
	}
	for _, path := range []string{"alias.doc", "fileShortcut"} {
		page, err := c.browse(ctx, path, "")
		if err != nil || !page.File || page.Items[0].Name != "same.txt" {
			t.Fatal(page, err)
		}
		body, _, err := c.Drive(ctx, DriveOperation{Action: "download", ReadPath: path, ID: "doc", Key: "same.txt"})
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(body)
		body.Close()
		if string(b) != "sample" {
			t.Fatal(string(b))
		}
	}
	for _, path := range []string{"alias.alias", "alias.nested.loop", "alias.shared", "alias.missing", "../root", "root", "alias.doc.loop"} {
		if _, err := c.browse(ctx, path, ""); err == nil {
			t.Fatal(path)
		}
	}
	for _, action := range []string{"delete", "trash", "rename", "move", "upload", "folder", "restore", "download"} {
		if _, _, err := c.Drive(ctx, DriveOperation{Action: action, ReadPath: "alias.doc", ID: "different", Key: "same.txt"}); err == nil {
			t.Fatal(action)
		}
	}
	revoked = true
	if _, _, err := c.Drive(ctx, DriveOperation{Action: "download", ReadPath: "alias.doc", ID: "doc", Key: "same.txt"}); !errors.Is(err, ErrDenied) {
		t.Fatal(err)
	}
	if len(c.paths) != 0 {
		t.Fatal("read path polluted write cache")
	}
}

func TestGoogleBrowseBoundary(t *testing.T) {
	for _, root := range []string{"root", "restricted"} {
		ctx, c := metadataTest(root, func(r *http.Request) (*http.Response, error) {
			id := strings.TrimPrefix(r.URL.Path, "/drive/v3/files/")
			if r.URL.Query().Get("alt") != "" || r.URL.Query().Get("q") != "" {
				t.Fatal("unauthorized content request")
			}
			if id == "root" {
				return driveReply(200, `{"id":"actual"}`)
			}
			if id == "alias" {
				return driveReply(200, `{"id":"alias","parents":["restricted"],"trashed":false,"mimeType":"application/vnd.google-apps.shortcut","shortcutDetails":{"targetId":"outside"}}`)
			}
			if id == "noDownload" {
				return driveReply(200, `{"id":"noDownload","parents":["restricted"],"sharedWithMeTime":"today","trashed":false,"mimeType":"text/plain","capabilities":{"canDownload":false}}`)
			}
			if id == "gone" {
				return driveReply(200, `{"id":"gone","parents":["restricted"],"trashed":true,"mimeType":"text/plain"}`)
			}
			return driveReply(200, fmt.Sprintf(`{"id":%q,"mimeType":"application/vnd.google-apps.folder","trashed":false}`, id))
		})
		for _, id := range []string{"outside", "alias", "noDownload", "gone"} {
			if _, err := c.browse(ctx, id, ""); err == nil {
				t.Fatal(root, id)
			}
		}
	}
}

// The target ID comes with the listing: no resource key and no lookup of the target.
func TestGoogleShortcutTarget(t *testing.T) {
	var lists int
	ctx, c := metadataTest("root", func(r *http.Request) (*http.Response, error) {
		q := r.URL.Query()
		switch r.URL.Path {
		case "/drive/v3/files/root":
			return driveReply(200, `{"id":"actual"}`)
		case "/drive/v3/files/shared":
			return driveReply(200, `{"id":"shared","mimeType":"application/vnd.google-apps.folder","sharedWithMeTime":"2026-01-01T00:00:00Z","trashed":false}`)
		}
		if r.URL.Path != "/drive/v3/files" {
			t.Fatal("extra call", r.URL)
		}
		lists++
		if f := q.Get("fields"); !strings.Contains(f, "shortcutDetails(targetId,targetMimeType)") || strings.Contains(strings.ToLower(f), "resourcekey") {
			t.Fatal(f)
		}
		parent := "actual"
		if strings.HasPrefix(q.Get("q"), "'shared'") {
			parent = "shared"
		}
		return driveReply(200, fmt.Sprintf(`{"files":[{"id":"link","name":"Team","parents":[%q],"mimeType":"application/vnd.google-apps.shortcut","shortcutDetails":{"targetId":"pool","targetMimeType":"application/vnd.google-apps.folder"}}]}`, parent))
	})
	page, err := c.ListObjects(ctx, "", "/", "", 200)
	if err != nil || len(page.Objects) != 1 || page.Objects[0].ID != "link" || page.Objects[0].ShortcutTarget != "pool" {
		t.Fatal(page, err)
	}
	for view, term := range map[string]string{"search": "Team", "browse": "shared", "shared": ""} {
		page, err := c.Metadata(ctx, view, term, "")
		if err != nil || len(page.Items) != 1 || page.Items[0].ID != "link" || page.Items[0].ShortcutTarget != "pool" {
			t.Fatal(view, page, err)
		}
	}
	if lists != 4 {
		t.Fatal(lists)
	}
}
