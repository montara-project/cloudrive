package connectors

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"golang.org/x/oauth2"
)

type driveHTTP func(*http.Request) (*http.Response, error)

func (f driveHTTP) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func driveReply(status int, data string) (*http.Response, error) {
	return &http.Response{StatusCode: status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(data))}, nil
}

func TestDriveOperations(t *testing.T) {
	for _, action := range []string{"upload", "folder", "download", "rename", "move", "trash"} {
		for scenario, want := range map[string]error{"success": nil, "missing": ErrMissing, "denied": ErrDenied, "collision": ErrCollision} {
			t.Run(action+"/"+scenario, func(t *testing.T) {
				called := false
				transport := driveHTTP(func(r *http.Request) (*http.Response, error) {
					q := r.URL.Query()
					if r.Method == "GET" && r.URL.Path == "/drive/v3/files" {
						var id string
						switch q.Get("q") {
						case "name = 'src' and 'root' in parents and trashed = false":
							if scenario != "missing" {
								id = "srcID"
							}
						case "name = 'dst' and 'root' in parents and trashed = false":
							id = "dstID"
						case "name = 'item' and 'srcID' in parents and trashed = false":
							if action == "folder" || action == "upload" {
								if scenario == "collision" {
									id = "dup"
								}
							} else {
								if scenario == "collision" && (action == "download" || action == "trash") {
									return driveReply(200, `{"files":[{"id":"1"},{"id":"2"}]}`)
								}
								return driveReply(200, `{"files":[{"id":"fileID","size":"3"}]}`)
							}
						case "name = 'new' and 'srcID' in parents and trashed = false", "name = 'item' and 'dstID' in parents and trashed = false":
							if scenario == "collision" {
								id = "dup"
							}
						default:
							t.Fatalf("unexpected lookup %v", q)
						}
						if id == "" {
							return driveReply(200, `{"files":[]}`)
						}
						return driveReply(200, fmt.Sprintf(`{"files":[{"id":"%s","mimeType":"%s"}]}`, id, folderMime))
					}
					called = true
					var body string
					if r.Body != nil {
						data, err := io.ReadAll(r.Body)
						if err != nil {
							t.Fatal(err)
						}
						body = string(data)
					}
					route := r.Method + " " + r.URL.Path
					switch action {
					case "download":
						if route != "GET /drive/v3/files/fileID" || q.Get("alt") != "media" {
							t.Fatal(route, q)
						}
					case "upload":
						if route != "POST /upload/drive/v3/files" || q.Get("uploadType") != "multipart" || !strings.Contains(body, "abc") || !strings.Contains(body, `"parents":["srcID"]`) || int64(len(body)) != r.ContentLength {
							t.Fatal(route, q, body)
						}
					case "folder":
						if route != "POST /drive/v3/files" || !strings.Contains(body, folderMime) || !strings.Contains(body, `"parents":["srcID"]`) {
							t.Fatal(route, body)
						}
					default:
						if route != "PATCH /drive/v3/files/fileID" {
							t.Fatal(route)
						}
						if action == "rename" && body != `{"name":"new"}` || action == "move" && (q.Get("addParents") != "dstID" || q.Get("removeParents") != "srcID") || action == "trash" && body != `{"trashed":true}` {
							t.Fatal(q, body)
						}
					}
					if scenario == "denied" {
						return driveReply(403, "denied")
					}
					if action == "download" {
						return driveReply(200, "abc")
					}
					return driveReply(200, `{"id":"newID"}`)
				})
				ctx := context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: transport})
				c := &gdriveConnector{rootFolder: "root", tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "test"}), paths: map[string]driveFile{"src/item": {ID: "stale"}}}
				op := DriveOperation{Action: action, Key: "src/item", Body: strings.NewReader("abc"), Size: 3, Destination: "new"}
				if action == "move" {
					op.Destination = "dst"
				}
				b, _, err := c.Drive(ctx, op)
				if !errors.Is(err, want) || called != (scenario == "success" || scenario == "denied") {
					t.Fatal(err, called)
				}
				if action == "download" && err == nil {
					defer b.Close()
					data, _ := io.ReadAll(b)
					if string(data) != "abc" {
						t.Fatal(data)
					}
				}
			})
		}
	}
}

func TestDriveResumable(t *testing.T) {
	const size = 6 << 20
	sent := false
	transport := driveHTTP(func(r *http.Request) (*http.Response, error) {
		switch r.Method {
		case "GET":
			return driveReply(200, `{"files":[]}`)
		case "POST":
			if r.URL.Path != "/upload/drive/v3/files" || r.URL.Query().Get("uploadType") != "resumable" || r.Header.Get("X-Upload-Content-Length") != "6291456" {
				t.Fatal(r.URL, r.Header)
			}
			resp, _ := driveReply(200, "")
			resp.Header.Set("Location", "https://www.googleapis.com/upload/drive/v3/files?upload_id=123")
			return resp, nil
		case "PUT":
			n, err := io.Copy(io.Discard, r.Body)
			if r.URL.Query().Get("upload_id") != "123" || r.ContentLength != size || err != nil || n != size {
				t.Fatal(r.URL, n, err)
			}
			sent = true
			return driveReply(200, `{}`)
		default:
			t.Fatal(r.Method)
			return nil, nil
		}
	})
	ctx := context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: transport})
	c := &gdriveConnector{rootFolder: "root", tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "test"})}
	_, _, err := c.Drive(ctx, DriveOperation{Action: "upload", Key: "item", Size: size, Body: strings.NewReader(strings.Repeat("a", size))})
	if err != nil || !sent {
		t.Fatal(err, sent)
	}
}

func TestDriveExport(t *testing.T) {
	transport := driveHTTP(func(r *http.Request) (*http.Response, error) {
		if r.URL.Path == "/drive/v3/files" {
			return driveReply(200, `{"files":[{"id":"abc","mimeType":"application/vnd.google-apps.document"}]}`)
		}
		if r.URL.Path != "/drive/v3/files/abc/export" || r.URL.Query().Get("mimeType") != "application/pdf" {
			t.Fatal(r.URL)
		}
		return driveReply(200, "pdf")
	})
	ctx := context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: transport})
	c := &gdriveConnector{rootFolder: "root", tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "test"})}
	body, obj, err := c.Drive(ctx, DriveOperation{Action: "download", Key: "doc"})
	if err != nil {
		t.Fatal(err)
	}
	defer body.Close()
	if obj.Key != "doc.pdf" || obj.Size != -1 {
		t.Fatal(obj)
	}
}

func TestDriveS3(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/bucket/item" {
			t.Error(r.URL.Path)
		}
		switch r.Method {
		case "PUT":
			if r.Header.Get("If-None-Match") != "*" {
				t.Error("missing conditional upload")
			}
			w.WriteHeader(412)
			io.WriteString(w, "<Error><Code>PreconditionFailed</Code></Error>")
		case "GET":
			w.Header().Set("Last-Modified", "Wed, 21 Oct 2015 07:28:00 GMT")
			io.WriteString(w, "abc")
		case "HEAD":
			w.WriteHeader(404)
		default:
			t.Error(r.Method)
		}
	}))
	defer server.Close()
	c, err := newS3Connector(AccountInput{AllowPrivateEndpoints: true}, Credentials{"access_key_id": "test", "secret_access_key": "test", "endpoint": strings.TrimPrefix(server.URL, "http://"), "bucket": "bucket", "region": "us-east-1", "secure": false})
	if err != nil {
		t.Fatal(err)
	}
	for action, want := range map[string]error{"upload": ErrCollision, "download": nil, "delete": ErrMissing, "trash": ErrNotSupported} {
		body, _, err := c.Drive(t.Context(), DriveOperation{Action: action, Key: "item", Size: 3, Body: strings.NewReader("abc")})
		if !errors.Is(err, want) {
			t.Fatal(action, err)
		}
		if body != nil {
			defer body.Close()
			b, _ := io.ReadAll(body)
			if string(b) != "abc" {
				t.Fatal(string(b))
			}
		}
	}
}

func TestUploadReservation(t *testing.T) {
	started, release := make(chan struct{}), make(chan struct{})
	transport := driveHTTP(func(r *http.Request) (*http.Response, error) {
		if r.Method == "POST" && strings.HasPrefix(r.URL.Path, "/upload/") {
			close(started)
			<-release
			return driveReply(200, `{"id":"new"}`)
		}
		if r.URL.Query().Get("alt") == "media" {
			return driveReply(200, "abc")
		}
		if strings.Contains(r.URL.Query().Get("q"), "name = 'file'") {
			return driveReply(200, `{"files":[{"id":"file"}]}`)
		}
		if r.Method == "POST" {
			return driveReply(200, `{"id":"dir"}`)
		}
		return driveReply(200, `{"files":[]}`)
	})
	ctx := context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: transport})
	c := &gdriveConnector{rootFolder: "root", tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "test"})}
	done := make(chan error, 1)
	go func() {
		_, _, err := c.Drive(ctx, DriveOperation{Action: "upload", Key: "busy", Body: strings.NewReader("abc"), Size: 3})
		done <- err
	}()
	<-started
	check := make(chan error, 1)
	go func() {
		body, _, err := c.Drive(ctx, DriveOperation{Action: "download", Key: "file"})
		if err == nil {
			body.Close()
			_, _, err = c.Drive(ctx, DriveOperation{Action: "folder", Key: "other"})
		}
		if err == nil {
			_, _, err = c.Drive(ctx, DriveOperation{Action: "rename", Key: "file", Destination: "busy"})
			if !errors.Is(err, ErrCollision) {
				err = fmt.Errorf("expected collision, got %v", err)
			} else {
				err = nil
			}
		}
		check <- err
	}()
	select {
	case err := <-check:
		if err != nil {
			t.Error(err)
		}
	case <-time.After(2 * time.Second):
		t.Error("unrelated actions blocked")
	}
	close(release)
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}

func TestDriveRejectsSameNameReplacement(t *testing.T) {
	transport := driveHTTP(func(r *http.Request) (*http.Response, error) {
		if r.Method != "GET" || r.URL.Path != "/drive/v3/files" {
			t.Fatal("attempted to access replacement", r.Method, r.URL)
		}
		return driveReply(200, `{"files":[{"id":"new","name":"report.pdf","mimeType":"application/pdf"}]}`)
	})
	ctx := context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: transport})
	c := &gdriveConnector{rootFolder: "root", tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "test"})}
	for _, action := range []string{"download", "trash", "rename", "move"} {
		_, _, err := c.Drive(ctx, DriveOperation{ID: "old", Key: "report.pdf", Action: action, Destination: "other"})
		if !errors.Is(err, ErrMissing) {
			t.Errorf("%s: %v", action, err)
		}
	}
}

func TestDriveRestore(t *testing.T) {
	for scenario, want := range map[string]error{"valid": nil, "live": ErrMissing, "outside": ErrMissing, "collision": ErrCollision, "wrong name": ErrMissing} {
		t.Run(scenario, func(t *testing.T) {
			writes := 0
			ctx, c := metadataTest("custom", func(r *http.Request) (*http.Response, error) {
				switch r.Method + " " + r.URL.Path {
				case "GET /drive/v3/files/item":
					return driveReply(200, fmt.Sprintf(`{"id":"item","name":"file","parents":["folder"],"trashed":%t}`, scenario != "live"))
				case "GET /drive/v3/files/folder":
					if scenario == "outside" {
						return driveReply(200, `{"id":"folder","name":"dir","mimeType":"application/vnd.google-apps.folder"}`)
					}
					return driveReply(200, `{"id":"folder","name":"dir","parents":["custom"],"mimeType":"application/vnd.google-apps.folder"}`)
				case "GET /drive/v3/files":
					if r.URL.Query().Get("q") != "name = 'file' and 'folder' in parents and trashed = false" {
						t.Fatal(r.URL)
					}
					if scenario == "collision" {
						return driveReply(200, `{"files":[{"id":"existing"}]}`)
					}
					return driveReply(200, `{"files":[]}`)
				case "PATCH /drive/v3/files/item":
					body, _ := io.ReadAll(r.Body)
					if string(body) != `{"trashed":false}` {
						t.Fatal(string(body))
					}
					writes++
					return driveReply(200, `{}`)
				default:
					t.Fatal(r.URL)
					return nil, ErrMissing
				}
			})
			c.paths["stale"] = driveFile{ID: "old"}
			op := DriveOperation{Action: "restore", Key: "file", ID: "item"}
			if scenario == "wrong name" {
				op.Key = "other"
			}
			_, _, err := c.Drive(ctx, op)
			if !errors.Is(err, want) || want == nil && (writes != 1 || len(c.paths) > 0) || want != nil && writes != 0 {
				t.Fatal(err, writes)
			}
		})
	}
	for _, c := range []DriveEditor{&localConnector{}, &smbConnector{}, &s3Connector{}} {
		if _, _, err := c.Drive(t.Context(), DriveOperation{Action: "restore", Key: "file", ID: "id"}); !errors.Is(err, ErrNotSupported) {
			t.Fatal(err)
		}
	}
}

func TestGoogleDriveReplace(t *testing.T) {
	for scenario, files := range map[string]string{
		"file":      `[{"id":"one","name":"file","mimeType":"text/plain"}]`,
		"folder":    `[{"id":"one","name":"file","mimeType":"application/vnd.google-apps.folder"}]`,
		"ambiguous": `[{"id":"one"},{"id":"two"}]`,
		"shortcut":  `[{"id":"one","name":"file","mimeType":"application/vnd.google-apps.shortcut"}]`,
		"missing":   `[]`,
	} {
		t.Run(scenario, func(t *testing.T) {
			writes := 0
			ctx, c := metadataTest("custom", func(r *http.Request) (*http.Response, error) {
				if r.Method == "GET" && r.URL.Query().Get("q") == "name = 'file' and 'custom' in parents and trashed = false" {
					return driveReply(200, `{"files":`+files+`}`)
				}
				if r.Method != "PATCH" || r.URL.Path != "/upload/drive/v3/files/one" || r.URL.Query().Get("uploadType") != "media" {
					t.Fatal(r.Method, r.URL)
				}
				body, _ := io.ReadAll(r.Body)
				if string(body) != "new" {
					t.Fatal(string(body))
				}
				writes++
				return driveReply(200, `{}`)
			})
			op := DriveOperation{Action: "upload", Key: "file", Size: 3, Body: strings.NewReader("new")}
			if scenario != "missing" {
				_, _, err := c.Drive(ctx, op)
				if !errors.Is(err, ErrCollision) || errors.Is(err, ErrReplaceable) != (scenario == "file") || writes != 0 {
					t.Fatal(err, writes)
				}
			}
			op.Replace = true
			_, _, err := c.Drive(ctx, op)
			if scenario == "file" {
				if err != nil || writes != 1 {
					t.Fatal(err, writes)
				}
			} else if err == nil || writes != 0 {
				t.Fatal(err, writes)
			}
		})
	}
}
