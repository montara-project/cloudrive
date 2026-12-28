package connectors

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func transferTestRequest(key string) TransferRequest {
	return TransferRequest{Key: key, Move: true, Authorize: func(context.Context) error { return nil }, Progress: func(string, int64, int64, int, int) {}}
}
func transferTestWrite(t *testing.T, name, data string) {
	t.Helper()
	if err := os.WriteFile(name, []byte(data), 0600); err != nil {
		t.Fatal(err)
	}
}
func TestTransfer702Local(t *testing.T) {
	for _, mode := range []string{"move", "copy", "collision", "revoked", "cancel", "changed", "replaced", "lost-copy", "invalid", "bad-id"} {
		t.Run(mode, func(t *testing.T) {
			src, dir := setupLocal(t)
			dest := filepath.Join(dir, "destination")
			if err := os.Mkdir(dest, 0700); err != nil {
				t.Fatal(err)
			}
			dst := &localConnector{folder: "team/docs/destination"}
			key := "sample"
			file := filepath.Join(dir, key)
			out := filepath.Join(dest, key)
			transferTestWrite(t, file, "data")
			r := transferTestRequest(key)
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			switch mode {
			case "copy":
				r.Move = false
			case "collision":
				transferTestWrite(t, out, "existing")
			case "cancel":
				cancel()
			case "bad-id":
				r.ID = "outside"
			case "invalid":
				r.Key = "../sample"
			}
			calls := 0
			r.Authorize = func(context.Context) error {
				calls++
				if calls == 2 {
					switch mode {
					case "revoked":
						return ErrDenied
					case "lost-copy":
						transferTestWrite(t, out, "oops")
					}
				}
				return nil
			}
			r.Progress = func(_ string, n, total int64, _, _ int) {
				if n == 8 && total == 16 {
					switch mode {
					case "changed":
						transferTestWrite(t, file, "edit")
					case "replaced":
						if err := os.Rename(file, file+".old"); err != nil {
							t.Fatal(err)
						}
						transferTestWrite(t, file, "data")
					}
				}
			}
			err := Transfer(ctx, src, dst, r)
			success := mode == "copy" || mode == "move"
			if (err == nil) != success {
				t.Fatalf("result %v", err)
			}
			if _, e := os.Stat(file); errors.Is(e, os.ErrNotExist) != (mode == "move") {
				t.Fatal("unexpected removal", e)
			}
			data, _ := os.ReadFile(out)
			if success && string(data) != "data" || mode == "collision" && string(data) != "existing" {
				t.Fatal("wrong destination")
			}
		})
	}
}
func TestTransfer702Folder(t *testing.T) {
	c, dir := setupLocal(t)
	for _, k := range []string{"a", "a/empty", "a/nested", "target"} {
		if e := os.Mkdir(filepath.Join(dir, k), 0700); e != nil {
			t.Fatal(e)
		}
	}
	transferTestWrite(t, filepath.Join(dir, "a/nested/f"), "data")
	r := transferTestRequest("a")
	r.Folder = true
	if e := Transfer(t.Context(), c, &localConnector{folder: "team/docs/target"}, r); e != nil {
		t.Fatal(e)
	}
	if _, e := os.Stat(filepath.Join(dir, "a")); !errors.Is(e, os.ErrNotExist) {
		t.Fatal(e)
	}
	if _, e := os.Stat(filepath.Join(dir, "target/a/empty")); e != nil {
		t.Fatal(e)
	}
	if b, e := os.ReadFile(filepath.Join(dir, "target/a/nested/f")); e != nil || string(b) != "data" {
		t.Fatal(e)
	}
}

func TestTransfer702Google(t *testing.T) {
	for _, mode := range []string{"move", "wrong-id", "denied", "version", "native", "incomplete", "shortcut", "corrupt", "duplicate-parent"} {
		t.Run(mode, func(t *testing.T) {
			dst, dir := setupLocal(t)
			trashed, reads := false, 0
			ctx, g := metadataTest("scope", func(req *http.Request) (*http.Response, error) {
				if req.URL.Path == "/drive/v3/files/f" {
					if req.Method == "PATCH" {
						data, _ := io.ReadAll(req.Body)
						if string(data) != `{"trashed":true}` || reads < 2 {
							t.Fatal("unsafe removal")
						}
						trashed = true
						return driveReply(200, "{}")
					}
					reads++
					if mode == "corrupt" && reads > 1 {
						return driveReply(200, "oops")
					}
					return driveReply(200, "data")
				}
				if req.URL.Path != "/drive/v3/files" || req.Method != "GET" {
					t.Fatal(req.URL)
				}
				query := req.URL.Query().Get("q")
				if mode == "duplicate-parent" {
					switch query {
					case driveNameQuery("dir", "scope"):
						return driveReply(200, `{"files":[{"id":"p","name":"dir","mimeType":"application/vnd.google-apps.folder","capabilities":{"canListChildren":true}},{"id":"p2","name":"dir","mimeType":"application/vnd.google-apps.folder","capabilities":{"canListChildren":true}}]}`)
					case driveNameQuery("x", "p"):
						return driveReply(200, `{"files":[]}`)
					case driveNameQuery("x", "p2"):
					default:
						t.Fatal(query)
					}
				} else if query != driveNameQuery("x", "scope") {
					t.Fatal(query)
				}
				mime, version := "text/plain", "1"
				if mode == "native" {
					mime = "application/vnd.google-apps.document"
				}
				if mode == "shortcut" {
					mime = "application/vnd.google-apps.shortcut"
				}
				if mode == "version" && reads > 0 {
					version = "2"
				}
				return driveReply(200, fmt.Sprintf(`{"incompleteSearch":%t,"files":[{"name":"x","id":"f","mimeType":"%s","size":"4","version":"%s","capabilities":{"canCopy":true,"canDownload":true,"canTrash":%t}}]}`, mode == "incomplete", mime, version, mode != "denied"))
			})
			r := transferTestRequest("x")
			r.ID = "f"
			if mode == "duplicate-parent" {
				r.Key = "dir/x"
			}
			if mode == "wrong-id" {
				r.ID = "foreign"
			}
			err := Transfer(ctx, g, dst, r)
			ok := mode == "move" || mode == "duplicate-parent"
			if trashed != ok || (err == nil) != ok {
				t.Fatalf("trashed %v err %v", trashed, err)
			}
			if ok {
				if b, e := os.ReadFile(filepath.Join(dir, "x")); e != nil || string(b) != "data" {
					t.Fatal(e)
				}
			}
		})
	}
}

func TestTransfer702S3Root(t *testing.T) {
	for _, mode := range []string{"s3", "b2", "precondition"} {
		t.Run(mode, func(t *testing.T) {
			dst, _ := setupLocal(t)
			deletes := 0
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/bucket/root/file" {
					t.Error("wrong key", r.URL.Path)
					w.WriteHeader(403)
					return
				}
				if r.Method == "DELETE" {
					deletes++
					if r.Header.Get("If-Match") != `"abc"` || !strings.Contains(r.URL.Query().Get("X-Amz-SignedHeaders"), "if-match") {
						t.Error("missing signed condition")
					}
					if mode == "precondition" {
						w.WriteHeader(412)
					} else {
						w.WriteHeader(204)
					}
					return
				}
				w.Header().Set("Content-Length", "4")
				w.Header().Set("Last-Modified", "Wed, 21 Oct 2015 07:28:00 GMT")
				w.Header().Set("ETag", `"abc"`)
				if r.Method == "GET" {
					io.WriteString(w, "data")
				}
			}))
			defer server.Close()
			src := b2TestClient(t, strings.TrimPrefix(server.URL, "http://"), false)
			src.rootPrefix = "root/"
			if mode != "b2" {
				src.b2Drive = nil
			}
			err := Transfer(t.Context(), src, dst, transferTestRequest("file"))
			if (err == nil) == (mode == "precondition") || deletes != 1 {
				t.Fatalf("deletes %d err %v", deletes, err)
			}
		})
	}
}

func TestTransfer702GoogleDestination(t *testing.T) {
	for _, mode := range []string{"move", "conflict", "denied", "corrupt"} {
		t.Run(mode, func(t *testing.T) {
			src, dir := setupLocal(t)
			transferTestWrite(t, filepath.Join(dir, "file"), "data")
			writes := 0
			ctx, dst := metadataTest("scope", func(r *http.Request) (*http.Response, error) {
				switch r.URL.Path {
				case "/drive/v3/files/scope":
					return driveReply(200, fmt.Sprintf(`{"id":"scope","mimeType":"application/vnd.google-apps.folder","capabilities":{"canAddChildren":%t}}`, mode != "denied"))
				case "/drive/v3/files":
					if r.URL.Query().Get("q") != driveNameQuery("file", "scope") {
						t.Fatal("wrong scope")
					}
					if mode == "conflict" || writes > 0 {
						return driveReply(200, `{"files":[{"id":"target","name":"file","size":"4","version":"4","mimeType":"text/plain","capabilities":{"canDownload":true,"canCopy":true}}]}`)
					}
					return driveReply(200, `{"files":[]}`)
				case "/upload/drive/v3/files":
					writes++
					data, err := io.ReadAll(r.Body)
					if r.Method != "POST" || err != nil || !strings.Contains(string(data), `"parents":["scope"]`) || !strings.Contains(string(data), "data") {
						t.Fatal("wrong upload")
					}
					return driveReply(200, `{"id":"target","name":"file","size":"4"}`)
				case "/drive/v3/files/target":
					if mode == "corrupt" {
						return driveReply(200, "oops")
					}
					return driveReply(200, "data")
				}
				t.Fatal(r.URL.Path)
				return nil, nil
			})
			err := Transfer(ctx, src, dst, transferTestRequest("file"))
			if (err == nil) != (mode == "move") || writes > 1 || ((mode == "denied" || mode == "conflict") && writes != 0) {
				t.Fatal(err, writes)
			}
			if _, e := os.Stat(filepath.Join(dir, "file")); errors.Is(e, os.ErrNotExist) != (mode == "move") {
				t.Fatal("source state", e)
			}
		})
	}
}

func TestTransfer702S3Destination(t *testing.T) {
	for _, mode := range []string{"move", "conflict", "ambiguous", "corrupt", "s3"} {
		t.Run(mode, func(t *testing.T) {
			src, dir := setupLocal(t)
			transferTestWrite(t, filepath.Join(dir, "file"), "data")
			writes := 0
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("X-Amz-Request-Id", "request")
				if r.URL.Query().Get("list-type") == "2" {
					io.WriteString(w, `<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>`)
					return
				}
				if r.URL.Path != "/bucket/root/file" {
					t.Error(r.URL.Path)
					w.WriteHeader(403)
					return
				}
				if r.Method == "HEAD" && writes == 0 && mode != "conflict" {
					if mode == "ambiguous" {
						w.Header().Del("X-Amz-Request-Id")
					}
					w.WriteHeader(404)
					return
				}
				w.Header().Set("Last-Modified", "Wed, 21 Oct 2015 07:28:00 GMT")
				w.Header().Set("ETag", `"abc"`)
				if r.Method == "PUT" {
					writes++
					data, e := io.ReadAll(r.Body)
					if mode == "s3" && r.Header.Get("If-None-Match") != "*" {
						t.Error("missing conditional PUT")
					}
					if !strings.Contains(string(data), "data") || e != nil {
						t.Error("payload")
					}
					return
				}
				w.Header().Set("Content-Length", "4")
				if r.Method == "GET" {
					if mode == "corrupt" {
						io.WriteString(w, "oops")
					} else {
						io.WriteString(w, "data")
					}
				}
			}))
			defer server.Close()
			dst := b2TestClient(t, strings.TrimPrefix(server.URL, "http://"), false)
			dst.rootPrefix = "root/"
			if mode == "s3" {
				dst.b2Drive = nil
			}
			err := Transfer(t.Context(), src, dst, transferTestRequest("file"))
			if (err == nil) != (mode == "move" || mode == "s3") || writes > 1 || ((mode == "ambiguous" || mode == "conflict") && writes != 0) {
				t.Fatal(err, writes)
			}
			if _, e := os.Stat(filepath.Join(dir, "file")); errors.Is(e, os.ErrNotExist) != (mode == "move" || mode == "s3") {
				t.Fatal("source state", e)
			}
		})
	}
}
