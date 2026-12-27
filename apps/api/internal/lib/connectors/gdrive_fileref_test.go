package connectors

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"

	"golang.org/x/oauth2"
)

func TestPublicLinkGoogle(t *testing.T) {
	for _, scenario := range []string{"nested", "custom root", "moved outside", "trashed", "trashed ancestor", "folder", "shortcut", "replacement", "deleted", "pdf", "cycle", "missing trash flag"} {
		t.Run(scenario, func(t *testing.T) {
			lookup := true
			transport := driveHTTP(func(r *http.Request) (*http.Response, error) {
				if r.Method != "GET" {
					t.Fatal(r.Method)
				}
				id := strings.TrimPrefix(r.URL.Path, "/drive/v3/files")
				if id == "" {
					if !lookup {
						t.Fatal("resolved by name after creation")
					}
					return driveReply(200, `{"files":[{"id":"original","name":"report"}]}`)
				}
				if r.URL.Query().Get("alt") == "media" || strings.HasSuffix(id, "/export") {
					if id != "/original" && !(scenario == "pdf" && id == "/original/export" && r.URL.Query().Get("mimeType") == "application/pdf") {
						t.Fatal(id)
					}
					return driveReply(200, "original")
				}
				switch id {
				case "/root", "/custom":
					return driveReply(200, fmt.Sprintf(`{"id":"%s","trashed":false,"mimeType":"%s"}`, map[bool]string{true: "custom", false: "realRoot"}[id == "/custom"], folderMime))
				case "/original":
					if scenario == "deleted" {
						return driveReply(404, "")
					}
					mime := "text/plain"
					switch scenario {
					case "folder":
						mime = folderMime
					case "shortcut":
						mime = "application/vnd.google-apps.shortcut"
					case "pdf":
						mime = "application/vnd.google-apps.document"
					case "missing trash flag":
						return driveReply(200, `{"id":"original","parents":["realRoot"],"mimeType":"text/plain"}`)
					}
					return driveReply(200, fmt.Sprintf(`{"id":"original","name":"report","size":"8","mimeType":"%s","parents":["sub"],"trashed":%t}`, mime, scenario == "trashed"))
				case "/sub":
					parent := "realRoot"
					switch scenario {
					case "custom root":
						parent = "custom"
					case "cycle":
						parent = "sub"
					case "moved outside":
						parent = "outside"
					}
					return driveReply(200, fmt.Sprintf(`{"id":"sub","mimeType":"%s","parents":["%s"],"trashed":%t}`, folderMime, parent, scenario == "trashed ancestor"))
				case "/outside":
					return driveReply(200, `{"id":"outside","mimeType":"application/vnd.google-apps.folder","trashed":false}`)
				}
				t.Fatal(id)
				return nil, nil
			})
			ctx := context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: transport})
			c := &gdriveConnector{tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "fake"}), rootFolder: "stale"}
			settings := `{}`
			if scenario == "custom root" {
				settings = `{"root_folder_id":"custom"}`
			}
			refs, err := c.FileReferences([]byte(settings))
			if err != nil {
				t.Fatal(err)
			}
			id, err := refs.ResolveFile(ctx, "report")
			if err != nil || id != "original" {
				t.Fatal(err)
			}
			lookup = false
			for _, download := range []bool{false, true} {
				body, obj, err := refs.ReadFile(ctx, id, download)
				switch scenario {
				case "nested", "custom root", "replacement", "pdf":
					if err != nil {
						t.Fatal(err)
					}
					if obj.ID != id {
						t.Fatalf("provider ID %q, want %q", obj.ID, id)
					}
					if scenario == "pdf" && (obj.Key != "report.pdf" || obj.Size != -1) {
						t.Fatal(obj)
					}
					if download {
						b, err := io.ReadAll(body)
						body.Close()
						if err != nil || string(b) != "original" {
							t.Fatal(err)
						}
					} else if body != nil {
						t.Fatal("unexpected body")
					}
				default:
					if err == nil || body != nil {
						t.Fatal("expected inaccessible")
					}
				}
			}
		})
	}
}
