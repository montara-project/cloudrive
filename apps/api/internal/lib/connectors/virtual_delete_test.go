package connectors

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"

	"golang.org/x/oauth2"
)

type deleteCase struct {
	name, key string
	meta      string // fresh metadata, "" = not found
	status    int    // of the metadata call when it fails otherwise
	blobAt    string // "", "child", "page2" or "fail"
	want      error
	deleted   bool
	anyError  bool
}

func deleteCases(file, folder string) []deleteCase {
	return []deleteCase{
		{name: "file", key: "docs/a", meta: file, deleted: true},
		{name: "clean folder", key: "docs/a", meta: folder, deleted: true},
		{name: "blob in subfolder", key: "docs/a", meta: folder, blobAt: "child", want: ErrVirtualBlob},
		{name: "blob on second page", key: "docs/a", meta: folder, blobAt: "page2", want: ErrVirtualBlob},
		{name: "unreadable tree", key: "docs/a", meta: folder, blobAt: "fail", anyError: true},
		{name: "missing", key: "docs/a", want: ErrMissing},
		{name: "outage", key: "docs/a", status: 503, anyError: true},
		{name: "no id", key: "docs/a", meta: "{}", anyError: true},
	}
}

func (tc deleteCase) check(t *testing.T, ctx context.Context, conn Connector, deleted *bool) {
	t.Helper()
	err := conn.DeleteObject(ctx, tc.key)
	if tc.anyError && (err == nil || errors.Is(err, ErrMissing)) || !tc.anyError && !errors.Is(err, tc.want) || *deleted != tc.deleted {
		t.Fatal(err, *deleted)
	}
}

func deleteContext(t *testing.T, transport driveHTTP) (context.Context, oauth2.TokenSource) {
	return context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: transport}), oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "fake"})
}

func TestDropboxDeleteChecksTree(t *testing.T) {
	cases := append(deleteCases(`{".tag":"file","id":"id:X","name":"a"}`, `{".tag":"folder","id":"id:X","name":"a"}`),
		deleteCase{name: "engine deletes its blob", key: testBlob, meta: fmt.Sprintf(`{".tag":"file","id":"id:X","name":%q}`, testBlob), deleted: true},
		deleteCase{name: "other case", key: "docs/A", meta: `{".tag":"file","id":"id:X","name":"a"}`, want: ErrMissing})
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			deleted := false
			ctx, src := deleteContext(t, func(r *http.Request) (*http.Response, error) {
				raw, _ := io.ReadAll(r.Body)
				body := string(raw)
				switch r.URL.Path {
				case "/2/files/get_metadata":
					if !strings.Contains(body, `"/root/`+tc.key+`"`) {
						t.Fatal(body)
					}
					if tc.status != 0 {
						return driveReply(tc.status, "")
					}
					if tc.meta == "" {
						return driveReply(409, `{"error_summary":"path/not_found/"}`)
					}
					return driveReply(200, tc.meta)
				case "/2/files/list_folder":
					if !strings.Contains(body, `"path":"id:X"`) || !strings.Contains(body, `"recursive":true`) {
						t.Fatal(body)
					}
					switch tc.blobAt {
					case "child":
						return driveReply(200, fmt.Sprintf(`{"entries":[{".tag":"folder","name":"a"},{".tag":"file","name":%q}]}`, testBlob))
					case "fail":
						return driveReply(500, "")
					}
					return driveReply(200, `{"entries":[{".tag":"file","name":"b"}],"cursor":"c1","has_more":true}`)
				case "/2/files/list_folder/continue":
					if tc.blobAt == "page2" {
						return driveReply(200, fmt.Sprintf(`{"entries":[{".tag":"file","name":%q}]}`, testBlob))
					}
					return driveReply(200, `{"entries":[]}`)
				case "/2/files/delete_v2":
					if body != `{"path":"id:X"}` {
						t.Fatal("not deleted by id: ", body)
					}
					deleted = true
					return driveReply(200, "{}")
				}
				t.Fatal(r.URL)
				return nil, nil
			})
			// A stale cache says that this is another, harmless file.
			c := &dropboxConnector{rootPath: "/root", tokenSrc: src, paths: map[string]dropboxEntry{tc.key: {Tag: "file", ID: "id:stale", Name: "a"}}}
			tc.check(t, ctx, c, &deleted)
		})
	}
}

func TestOneDriveDeleteChecksTree(t *testing.T) {
	cases := append(deleteCases(`{"id":"X","name":"a","file":{}}`, `{"id":"X","name":"a","folder":{}}`),
		deleteCase{name: "engine deletes its blob", key: testBlob, meta: fmt.Sprintf(`{"id":"X","name":%q,"file":{}}`, testBlob), deleted: true},
		deleteCase{name: "path syntax names a blob", key: testBlob + ":", meta: fmt.Sprintf(`{"id":"X","name":%q,"file":{}}`, testBlob), want: ErrVirtualBlob},
		deleteCase{name: "account root", key: "/", meta: `{"id":"R","name":"pool","folder":{}}`, want: ErrVirtualBlob})
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			deleted := false
			ctx, src := deleteContext(t, func(r *http.Request) (*http.Response, error) {
				p := strings.TrimPrefix(r.URL.Path, "/v1.0/drives/d/items/")
				switch {
				case r.Method == "DELETE":
					if p != "X" {
						t.Fatal("not deleted by fresh id: ", p)
					}
					deleted = true
					return driveReply(204, "")
				case strings.HasPrefix(p, "R:/"): // below the configured root, not the drive root
					if tc.status != 0 {
						return driveReply(tc.status, "")
					}
					if tc.meta == "" {
						return driveReply(404, "")
					}
					return driveReply(200, tc.meta)
				case p == "X/children" && r.URL.Query().Get("page") == "":
					if tc.blobAt == "fail" {
						return driveReply(500, "")
					}
					return driveReply(200, `{"value":[{"id":"Y","name":"sub","folder":{}}],"@odata.nextLink":"https://graph.microsoft.com/v1.0/drives/d/items/X/children?page=2"}`)
				case p == "X/children" && tc.blobAt == "page2", p == "Y/children" && tc.blobAt == "child":
					return driveReply(200, fmt.Sprintf(`{"value":[{"id":"B","name":%q,"file":{}}]}`, testBlob))
				case p == "X/children", p == "Y/children":
					return driveReply(200, `{"value":[]}`)
				}
				t.Fatal(r.Method, r.URL)
				return nil, nil
			})
			c := &onedriveConnector{driveID: "d", rootItem: "R", tokenSrc: src, paths: map[string]graphItem{tc.key: {ID: "stale", Name: "a"}}}
			tc.check(t, ctx, c, &deleted)
		})
	}
}

// Reads, listings and writes must use the same root, or a delete hits a file
// that the account never showed.
func TestOneDriveRoot(t *testing.T) {
	for root, want := range map[string]string{"root": "/drives/d/root", "R": "/drives/d/items/R"} {
		c := &onedriveConnector{driveID: "d", rootItem: root}
		if c.itemPath("") != graphAPI+want || c.itemPath("a b/c") != graphAPI+want+":/a%20b/c" {
			t.Fatal(c.itemPath(""), c.itemPath("a b/c"))
		}
	}
}
