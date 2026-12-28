package connectors

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
)

var _ PoolMediaSource = (*gdriveConnector)(nil)

func mediaJSON(id string, patch poolJSON) poolJSON {
	f := poolJSON{
		"id": id, "name": "file-" + id + ".txt", "mimeType": "text/plain",
		"parents": []string{"parent1"}, "trashed": false, "ownedByMe": true, "shared": true,
		"size": "10", "modifiedTime": "2026-01-01T00:00:00Z",
		"owners": []poolJSON{{"permissionId": "p1", "emailAddress": "owner@gmail.com", "displayName": "Owner"}},
		"capabilities": poolJSON{
			"canDownload": true, "canListChildren": false, "canAddChildren": false,
			"canRename": true, "canTrash": true, "canMoveItemWithinDrive": true, "canCopy": true,
		},
	}
	for k, v := range patch {
		f[k] = v
	}
	return f
}

func jsonResp(status int, v any) (*http.Response, error) {
	b, _ := json.Marshal(v)
	return driveReply(status, string(b))
}

func TestPoolMediaStatAndErrors(t *testing.T) {
	cases := map[string]struct {
		id     string
		status int
		body   any
		want   error
	}{
		"ok":           {id: "f1", status: 200, body: mediaJSON("f1", nil)},
		"root":         {id: "root", want: ErrInvalidPath},
		"bad id":       {id: "bad/id", want: ErrInvalidPath},
		"shortcut":     {id: "f1", status: 200, body: mediaJSON("f1", poolJSON{"mimeType": shortcutMime}), want: ErrNotSupported},
		"shared drive": {id: "f1", status: 200, body: mediaJSON("f1", poolJSON{"driveId": "d1"}), want: ErrNotSupported},
		"trashed":      {id: "f1", status: 200, body: mediaJSON("f1", poolJSON{"trashed": true}), want: ErrMissing},
		"no owner":     {id: "f1", status: 200, body: mediaJSON("f1", poolJSON{"owners": nil}), want: ErrPoolUnavailable},
		"no trashed":   {id: "f1", status: 200, body: mediaJSON("f1", poolJSON{"trashed": nil}), want: ErrPoolUnavailable},
		"id mismatch":  {id: "f1", status: 200, body: mediaJSON("other", nil), want: ErrPoolUnavailable},
		"401":          {id: "f1", status: 401, body: poolJSON{"error": poolJSON{"message": "secret"}}, want: ErrGoogleAccountDenied},
		"403":          {id: "f1", status: 403, body: poolJSON{"error": poolJSON{"message": "secret"}}, want: ErrDenied},
		"404":          {id: "f1", status: 404, body: poolJSON{"error": poolJSON{"message": "secret"}}, want: ErrMissing},
		"429":          {id: "f1", status: 429, body: poolJSON{"error": poolJSON{"message": "secret"}}, want: ErrGoogleQuota},
		"500":          {id: "f1", status: 500, body: poolJSON{"error": poolJSON{"message": "secret"}}, want: ErrPoolUnavailable},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			ctx, c := categoryClient(t, func(r *http.Request) (*http.Response, error) {
				if r.Method != http.MethodGet {
					t.Fatalf("unexpected method %s", r.Method)
				}
				return jsonResp(tc.status, tc.body)
			})
			item, err := c.PoolMediaStat(ctx, tc.id)
			if tc.want != nil {
				if !errors.Is(err, tc.want) {
					t.Fatalf("got err %v, want %v", err, tc.want)
				}
				if strings.Contains(err.Error(), "secret") {
					t.Fatalf("leaked body: %v", err)
				}
				return
			}
			if err != nil || item.ID != "f1" || !item.CanRename || !item.CanTrash || !item.CanMoveItemWithinDrive {
				t.Fatalf("unexpected item %+v err %v", item, err)
			}
		})
	}

	// Non-default root must fail closed.
	ctx, c := categoryClient(t, func(r *http.Request) (*http.Response, error) {
		t.Fatal("must not call Google for non-default root")
		return nil, nil
	})
	c.rootFolder = "custom-root"
	if _, err := c.PoolMediaStat(ctx, "f1"); !errors.Is(err, ErrNotSupported) {
		t.Fatalf("got %v, want ErrNotSupported", err)
	}
}

func TestPoolMediaDownloadAndRange(t *testing.T) {
	ctx, c := categoryClient(t, func(r *http.Request) (*http.Response, error) {
		if r.URL.Query().Get("alt") == "media" {
			if rng := r.Header.Get("Range"); rng != "" {
				resp, _ := driveReply(206, "2345")
				resp.Header.Set("Content-Range", "bytes 2-5/10")
				resp.Header.Set("ETag", `"e1"`)
				return resp, nil
			}
			return driveReply(200, "0123456789")
		}
		return jsonResp(200, mediaJSON("f1", nil))
	})
	dl, err := c.PoolMediaDownload(ctx, "f1", "")
	if err != nil {
		t.Fatal(err)
	}
	b, _ := io.ReadAll(dl.Body)
	dl.Body.Close()
	if string(b) != "0123456789" || dl.Size != 10 || dl.Ranged {
		t.Fatalf("full dl: %q size=%d ranged=%v", b, dl.Size, dl.Ranged)
	}

	dl, err = c.PoolMediaDownload(ctx, "f1", "bytes=2-5")
	if err != nil {
		t.Fatal(err)
	}
	b, _ = io.ReadAll(dl.Body)
	dl.Body.Close()
	if string(b) != "2345" || !dl.Ranged || dl.Size != 4 || dl.ETag != `"e1"` {
		t.Fatalf("range dl: %+v %q", dl, b)
	}

	if _, err := c.PoolMediaDownload(ctx, "f1", "bytes=99-100"); !errors.Is(err, ErrRangeNotSatisfiable) {
		t.Fatalf("bad range: %v", err)
	}

	// Upstream ignoring Range (200) must fail closed.
	ctx2, c2 := categoryClient(t, func(r *http.Request) (*http.Response, error) {
		if r.URL.Query().Get("alt") == "media" {
			return driveReply(200, "0123456789")
		}
		return jsonResp(200, mediaJSON("f1", nil))
	})
	if _, err := c2.PoolMediaDownload(ctx2, "f1", "bytes=0-3"); !errors.Is(err, ErrNotSupported) {
		t.Fatalf("ignored range: %v", err)
	}

	// Folder, native Google, and canDownload=false rejected.
	for name, patch := range map[string]struct {
		patch poolJSON
		want  error
	}{
		"folder":      {poolJSON{"mimeType": folderMime}, ErrInvalidPath},
		"native":      {poolJSON{"mimeType": "application/vnd.google-apps.document"}, ErrNotSupported},
		"no download": {poolJSON{"capabilities": poolJSON{"canDownload": false}}, ErrDenied},
	} {
		t.Run(name, func(t *testing.T) {
			ctx, c := categoryClient(t, func(r *http.Request) (*http.Response, error) {
				return jsonResp(200, mediaJSON("f1", patch.patch))
			})
			if _, err := c.PoolMediaDownload(ctx, "f1", ""); !errors.Is(err, patch.want) {
				t.Fatalf("got %v, want %v", err, patch.want)
			}
		})
	}
}

func TestPoolMediaExportAndThumbnail(t *testing.T) {
	ctx, c := categoryClient(t, func(r *http.Request) (*http.Response, error) {
		if strings.HasSuffix(r.URL.Path, "/export") {
			if r.URL.Query().Get("mimeType") != "application/pdf" {
				t.Fatalf("unexpected export mime: %s", r.URL.Query().Get("mimeType"))
			}
			return driveReply(200, "%PDF-1.4")
		}
		if r.URL.Query().Get("fields") == "thumbnailLink" {
			return jsonResp(200, poolJSON{"thumbnailLink": "https://lh3.googleusercontent.com/abc"})
		}
		if r.URL.Host == "lh3.googleusercontent.com" {
			return driveReply(200, "pngbytes")
		}
		return jsonResp(200, mediaJSON("doc1", poolJSON{"mimeType": "application/vnd.google-apps.document", "size": nil}))
	})
	body, _, err := c.PoolMediaExport(ctx, "doc1", "application/pdf")
	if err != nil {
		t.Fatal(err)
	}
	b, _ := io.ReadAll(body)
	body.Close()
	if string(b) != "%PDF-1.4" {
		t.Fatalf("export got %q", b)
	}
	if _, _, err := c.PoolMediaExport(ctx, "doc1", "text/html"); !errors.Is(err, ErrNotSupported) {
		t.Fatalf("html export allowed: %v", err)
	}
	tb, _, err := c.PoolMediaThumbnail(ctx, "doc1")
	if err != nil {
		t.Fatal(err)
	}
	tb.Close()

	// Bad thumbnail host rejected.
	ctx2, c2 := categoryClient(t, func(r *http.Request) (*http.Response, error) {
		if r.URL.Query().Get("fields") == "thumbnailLink" {
			return jsonResp(200, poolJSON{"thumbnailLink": "https://evil.example/x"})
		}
		return jsonResp(200, mediaJSON("doc1", nil))
	})
	if _, _, err := c2.PoolMediaThumbnail(ctx2, "doc1"); !errors.Is(err, ErrNotSupported) {
		t.Fatalf("bad thumb host: %v", err)
	}
}

func TestPoolMediaWritesNoRetryNoOverwrite(t *testing.T) {
	// Name taken fails before POST.
	writes := 0
	ctx, c := categoryClient(t, func(r *http.Request) (*http.Response, error) {
		if r.Method == http.MethodPost {
			writes++
			return jsonResp(200, mediaJSON("newf", poolJSON{"mimeType": folderMime, "parents": []string{"p1"}}))
		}
		if r.URL.Query().Has("q") {
			return jsonResp(200, poolJSON{"files": []poolJSON{{"id": "dup"}}})
		}
		return jsonResp(200, mediaJSON("p1", poolJSON{"mimeType": folderMime, "capabilities": poolJSON{"canAddChildren": true}}))
	})
	if _, err := c.PoolMediaCreateFolder(ctx, "p1", "Dup"); !errors.Is(err, ErrCollision) || writes != 0 {
		t.Fatalf("collision: err=%v writes=%d", err, writes)
	}

	// Incomplete search fails closed as collision.
	ctxInc, cInc := categoryClient(t, func(r *http.Request) (*http.Response, error) {
		if r.URL.Query().Has("q") {
			return jsonResp(200, poolJSON{"incompleteSearch": true, "files": []poolJSON{}})
		}
		return jsonResp(200, mediaJSON("p1", poolJSON{"mimeType": folderMime, "capabilities": poolJSON{"canAddChildren": true}}))
	})
	if taken, err := cInc.PoolMediaNameTaken(ctxInc, "p1", "X"); err != nil || !taken {
		t.Fatalf("incompleteSearch: taken=%v err=%v", taken, err)
	}

	// 500 on write never retries.
	writes = 0
	ctx500, c500 := categoryClient(t, func(r *http.Request) (*http.Response, error) {
		if r.Method == http.MethodPost {
			writes++
			return driveReply(500, `{"error":{"message":"boom"}}`)
		}
		if r.URL.Query().Has("q") {
			return jsonResp(200, poolJSON{"files": []poolJSON{}})
		}
		return jsonResp(200, mediaJSON("p1", poolJSON{"mimeType": folderMime, "capabilities": poolJSON{"canAddChildren": true}}))
	})
	if _, err := c500.PoolMediaCreateFolder(ctx500, "p1", "New"); !errors.Is(err, ErrPoolUnavailable) || writes != 1 {
		t.Fatalf("create 500: err=%v writes=%d", err, writes)
	}

	// Rename same name is a no-op; different name sends exactly 1 PATCH.
	patches := 0
	ctxRen, cRen := categoryClient(t, func(r *http.Request) (*http.Response, error) {
		if r.Method == http.MethodPatch {
			patches++
			return jsonResp(200, mediaJSON("f1", poolJSON{"name": "new.txt"}))
		}
		if r.URL.Query().Has("q") {
			return jsonResp(200, poolJSON{"files": []poolJSON{}})
		}
		return jsonResp(200, mediaJSON("f1", nil))
	})
	if _, err := cRen.PoolMediaRename(ctxRen, "old", "f1", "new.txt"); err != ErrMissing || patches != 0 {
		t.Fatal("moved item accepted for Rename")
	}
	if _, err := cRen.PoolMediaRename(ctxRen, "parent1", "f1", "file-f1.txt"); err != nil || patches != 0 {
		t.Fatalf("same rename: err=%v patches=%d", err, patches)
	}
	if got, err := cRen.PoolMediaRename(ctxRen, "parent1", "f1", "new.txt"); err != nil || got.Name != "new.txt" || patches != 1 {
		t.Fatalf("rename: %+v err=%v patches=%d", got, err, patches)
	}

	// Move checks parent, dest, collision, sends addParents/removeParents.
	patches = 0
	ctxMov, cMov := categoryClient(t, func(r *http.Request) (*http.Response, error) {
		if r.Method == http.MethodPatch {
			patches++
			if r.URL.Query().Get("addParents") != "dst" || r.URL.Query().Get("removeParents") != "src" {
				t.Fatalf("bad move params: %s", r.URL.RawQuery)
			}
			return jsonResp(200, mediaJSON("f1", poolJSON{"parents": []string{"dst"}}))
		}
		if r.URL.Query().Has("q") {
			return jsonResp(200, poolJSON{"files": []poolJSON{}})
		}
		if strings.HasSuffix(r.URL.Path, "/dst") {
			return jsonResp(200, mediaJSON("dst", poolJSON{"mimeType": folderMime, "capabilities": poolJSON{"canAddChildren": true}}))
		}
		return jsonResp(200, mediaJSON("f1", poolJSON{"parents": []string{"src"}}))
	})
	if _, err := cMov.PoolMediaMove(ctxMov, "f1", "wrong", "dst"); !errors.Is(err, ErrMissing) || patches != 0 {
		t.Fatalf("wrong parent: err=%v patches=%d", err, patches)
	}
	if _, err := cMov.PoolMediaMove(ctxMov, "f1", "src", "dst"); err != nil || patches != 1 {
		t.Fatalf("move: err=%v patches=%d", err, patches)
	}

	// Trash uses PATCH trashed=true, never DELETE.
	patches = 0
	ctxTr, cTr := categoryClient(t, func(r *http.Request) (*http.Response, error) {
		if r.Method == http.MethodDelete {
			t.Fatal("permanent delete forbidden")
		}
		if r.Method == http.MethodPatch {
			patches++
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			if body["trashed"] != true {
				t.Fatalf("expected trashed=true, got %+v", body)
			}
			return jsonResp(200, poolJSON{"id": "f1", "trashed": true})
		}
		return jsonResp(200, mediaJSON("f1", nil))
	})
	if err := cTr.PoolMediaTrash(ctxTr, "old", "f1"); err != ErrMissing || patches != 0 {
		t.Fatal("moved item accepted for Trash")
	}
	if err := cTr.PoolMediaTrash(ctxTr, "parent1", "f1"); err != nil || patches != 1 {
		t.Fatalf("trash: err=%v patches=%d", err, patches)
	}
	if ValidPoolMediaName("a/b") || ValidPoolMediaName("..") || ValidPoolMediaName("a\x00b") || ValidPoolMediaName(strings.Repeat("x", 256)) {
		t.Fatal("invalid names accepted")
	}
}
