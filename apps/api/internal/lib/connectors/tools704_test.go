package connectors

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"

	"golang.org/x/oauth2"
)

const fixtureRoot704 = `{"id":"scope","mimeType":"application/vnd.google-apps.folder","trashed":false,"capabilities":{"canListChildren":true}}`
const fixtureFile704 = `{"id":"file","name":"Budget","mimeType":"text/plain","headRevisionId":"2","parents":["scope"],"trashed":false,"capabilities":{"canDownload":true,"canModifyContent":true,"canReadRevisions":true}}`
const settings704 = `{"root_folder_id":"scope"}`

func client704(t *testing.T, transport driveHTTP) (context.Context, *gdriveConnector) {
	ctx := context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: transport})
	return ctx, &gdriveConnector{tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "fake"}), rootFolder: "stale"}
}
func TestTools704ScopeAndActivities(t *testing.T) {
	for _, scenario := range []string{"valid", "outside", "cycle", "trashed", "wrong ID", "multiple parents", "scope denied", "disabled", "bad ID", "quota"} {
		t.Run(scenario, func(t *testing.T) {
			ctx, c := client704(t, func(r *http.Request) (*http.Response, error) {
				switch r.URL.Path {
				case "/drive/v3/files/scope":
					return driveReply(200, fixtureRoot704)
				case "/drive/v3/files/file":
					data := fixtureFile704
					switch scenario {
					case "outside":
						data = strings.Replace(data, "scope", "outside", 1)
					case "cycle":
						data = strings.Replace(data, "scope", "file", 1)
					case "trashed":
						data = strings.Replace(data, "false", "true", 1)
					case "wrong ID":
						data = strings.Replace(data, "file", "other", 1)
					case "multiple parents":
						data = strings.Replace(data, `"scope"`, `"scope","other"`, 1)
					}
					return driveReply(200, data)
				case "/drive/v3/files/outside":
					return driveReply(200, strings.Replace(fixtureRoot704, "scope", "outside", 1))
				case "/v2/activity:query":
					if scenario == "disabled" {
						return driveReply(403, `{"error":{"details":[{"reason":"SERVICE_DISABLED"}]}}`)
					}
					if scenario == "scope denied" {
						return driveReply(403, `{"error":{"reason":"ACCESS_TOKEN_SCOPE_INSUFFICIENT"}}`)
					}
					if scenario == "quota" {
						return driveReply(429, "")
					}
					b, _ := io.ReadAll(r.Body)
					if scenario != "valid" || r.Method != "POST" || r.URL.Host != "driveactivity.googleapis.com" || !strings.Contains(string(b), `"itemName":"items/file"`) {
						t.Fatal(scenario, string(b))
					}
					return driveReply(200, `{"activities":[{"primaryActionDetail":{"edit":{}},"timestamp":"2026-02-01T00:00:00Z","targets":[{"driveItem":{"name":"items/file","title":"private"}}]},{"primaryActionDetail":{"rename":{}},"timestamp":"private","targets":[{"driveItem":{"name":"items/other"}}]}],"nextPageToken":"p2"}`)
				}
				t.Fatal(r.URL)
				return nil, nil
			})
			q := Tools704Request{ID: "file"}
			if scenario == "bad ID" {
				q.ID = "../file"
			}
			page, err := c.Tools704(ctx, []byte(settings704), "activity", q)
			if scenario == "valid" {
				b, _ := json.Marshal(page)
				if err != nil || !strings.Contains(string(b), "edit") || !strings.Contains(string(b), "p2") || strings.Contains(string(b), "private") {
					t.Fatal(string(b), err)
				}
			} else if err == nil || scenario == "disabled" && !errors.Is(err, ErrDenied) || scenario == "scope denied" && !errors.Is(err, ErrToolsConsent) || scenario == "quota" && !errors.Is(err, ErrGoogleQuota) {
				t.Fatal(err)
			}
		})
	}
}
func TestTools704Search(t *testing.T) {
	ctx, c := client704(t, func(r *http.Request) (*http.Response, error) {
		if r.URL.Path == "/drive/v3/files/scope" {
			return driveReply(200, fixtureRoot704)
		}
		q := r.URL.Query()
		if q.Has("orderBy") || r.URL.Path != "/drive/v3/files" || q.Get("pageToken") != "p+/" || !strings.Contains(q.Get("q"), `name contains 'a\'b'`) || !strings.Contains(q.Get("q"), "starred = true") {
			t.Fatal(r.URL)
		}
		return driveReply(200, `{"nextPageToken":"more","files":[`+fixtureFile704+`,{"id":"foreign","name":"private","mimeType":"text/plain","trashed":false}]}`)
	})
	page, err := c.Tools704(ctx, []byte(settings704), "search", Tools704Request{Name: "a'b", Token: "p+/", Starred: "true", Kind: "pdf", Owner: "me", Text: "test", After: "2026-01-01"})
	b, _ := json.Marshal(page)
	if err != nil || !strings.Contains(string(b), "Budget") || strings.Contains(string(b), "private") || !strings.Contains(string(b), "more") {
		t.Fatal(string(b), err)
	}
	for _, q := range []Tools704Request{{Kind: "x or trash"}, {After: "bad"}, {Before: "2026-02-01", After: "2026-02-02"}, {Text: "a\nb"}} {
		if _, err := toolsFilter(q); err == nil {
			t.Fatal(q)
		}
	}
}
func TestTools704Exports(t *testing.T) {
	for _, format := range []string{"xlsx", "csv", "docx", "pptx", "bad", "denied"} {
		t.Run(format, func(t *testing.T) {
			kind := map[string]string{"docx": "document", "pptx": "presentation"}[format]
			if kind == "" {
				kind = "spreadsheet"
			}
			ctx, c := client704(t, func(r *http.Request) (*http.Response, error) {
				switch r.URL.Path {
				case "/drive/v3/files/scope":
					return driveReply(200, fixtureRoot704)
				case "/drive/v3/files/file":
					data := strings.Replace(fixtureFile704, "text/plain", native704+kind, 1)
					if format == "denied" {
						data = strings.Replace(data, "true", "false", 1)
					}
					return driveReply(200, data)
				case "/drive/v3/files/file/export":
					if r.URL.Query().Get("mimeType") != formats704[kind][format] {
						t.Fatal(r.URL)
					}
					return driveReply(200, "exported")
				}
				t.Fatal(r.URL)
				return nil, nil
			})
			want := format
			if format == "denied" {
				want = "csv"
			}
			data, err := c.Tools704(ctx, []byte(settings704), "export", Tools704Request{ID: "file", Format: want})
			if format == "bad" || format == "denied" {
				if err == nil {
					t.Fatal("unexpected export")
				}
			} else if err != nil || string(data.([]byte)) != "exported" {
				t.Fatal(err)
			}
		})
	}
}
func TestTools704Restore(t *testing.T) {
	for _, scenario := range []string{"success", "no pin consent", "no write", "stale", "wrong checksum", "concurrent", "precondition", "missing etag"} {
		t.Run(scenario, func(t *testing.T) {
			writes, reads := 0, 0
			ctx, c := client704(t, func(r *http.Request) (*http.Response, error) {
				switch r.URL.Path {
				case "/drive/v3/files/scope":
					return driveReply(200, fixtureRoot704)
				case "/drive/v3/files/file":
					reads++
					data := fixtureFile704
					if scenario == "no write" {
						data = strings.Replace(data, `"canModifyContent":true`, `"canModifyContent":false`, 1)
					}
					if scenario == "concurrent" && reads > 2 {
						data = strings.Replace(data, `"2"`, `"3"`, 1)
					}
					res, _ := driveReply(200, data)
					if scenario != "missing etag" {
						res.Header.Set("ETag", `"tag"`)
					}
					return res, nil
				case "/drive/v3/files/file/revisions/1":
					if r.Method == "PATCH" {
						writes++
						return driveReply(200, `{"id":"1","keepForever":true}`)
					}
					if r.URL.Query().Get("alt") == "media" {
						if scenario == "wrong checksum" {
							return driveReply(200, "bad")
						}
						return driveReply(200, "abc")
					}
					return driveReply(200, `{"id":"1","size":"3","mimeType":"text/plain","md5Checksum":"900150983cd24fb0d6963f7d28e17f72"}`)
				case "/upload/drive/v3/files/file":
					if r.Method == "DELETE" {
						return driveReply(204, "")
					}
					if r.Method == "PATCH" {
						if r.Header.Get("If-Match") != `"tag"` || r.URL.Query().Get("uploadType") != "resumable" {
							t.Fatal("init")
						}
						res, _ := driveReply(200, "")
						res.Header.Set("Location", "https://www.googleapis.com/upload/drive/v3/files/file?uploadType=resumable&upload_id=session")
						return res, nil
					}
					writes++
					b, _ := io.ReadAll(r.Body)
					if r.Method != "PUT" || string(b) != "abc" || r.Header.Get("If-Match") != `"tag"` {
						t.Fatal(r.Method, string(b))
					}
					if scenario == "precondition" {
						return driveReply(412, "")
					}
					return driveReply(200, `{"id":"file","size":"3","parents":["scope"],"headRevisionId":"3","md5Checksum":"900150983cd24fb0d6963f7d28e17f72"}`)
				}
				t.Fatal(r.URL)
				return nil, nil
			})
			q := Tools704Request{ID: "file", Revision: "1", Head: "2", Confirm: "Budget", Parent: "scope", Risk: true, Pin: scenario != "no pin consent"}
			if scenario == "stale" {
				q.Head = "0"
			}
			_, err := c.Tools704(ctx, []byte(settings704), "restore", q)
			expected := map[string]int{"success": 2, "precondition": 2, "wrong checksum": 1, "concurrent": 1}[scenario]
			if writes != expected || (err == nil) != (scenario == "success") {
				t.Fatal(writes, err)
			}
		})
	}
}
func TestTools704Changes(t *testing.T) {
	calls := 0
	ctx, c := client704(t, func(r *http.Request) (*http.Response, error) {
		calls++
		switch r.URL.Query().Get("pageToken") {
		case "":
			return driveReply(200, `{"startPageToken":"secret"}`)
		case "secret":
			return driveReply(200, `{"nextPageToken":"more","changes":[{"removed":true}]}`)
		case "more":
			return driveReply(200, `{"newStartPageToken":"private"}`)
		}
		t.Fatal(r.URL)
		return nil, nil
	})
	client, _ := c.client(ctx)
	s := &toolSession{ctx: ctx, client: client, remaining: 10}
	p := poll704{}
	if err := p.advance(s, c); err != nil {
		t.Fatal(err)
	}
	first := p.generation
	c.paths["test"] = driveFile{}
	if err := p.advance(s, c); err != nil || calls != 3 || first == p.generation || p.cursor != "private" || len(c.paths) != 0 {
		t.Fatal(err, calls, p.cursor)
	}
}

func TestTools704Revisions(t *testing.T) {
	ctx, c := client704(t, func(r *http.Request) (*http.Response, error) {
		switch r.URL.Path {
		case "/drive/v3/files/scope":
			return driveReply(200, fixtureRoot704)
		case "/drive/v3/files/file":
			return driveReply(200, fixtureFile704)
		case "/drive/v3/files/file/revisions":
			if r.Method != "GET" || r.URL.Query().Get("pageToken") != "p+/" {
				t.Fatal(r.Method, r.URL)
			}
			return driveReply(200, `{"revisions":[{"id":"1","size":"123","keepForever":true}],"nextPageToken":"more"}`)
		}
		t.Fatal(r.URL)
		return nil, nil
	})
	page, err := c.Tools704(ctx, []byte(settings704), "revisions", Tools704Request{ID: "file", Token: "p+/"})
	b, _ := json.Marshal(page)
	if err != nil || !strings.Contains(string(b), `"keepForever":true`) || !strings.Contains(string(b), "more") {
		t.Fatal(string(b), err)
	}
}
