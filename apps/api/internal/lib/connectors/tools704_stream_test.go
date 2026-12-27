package connectors

import (
	"context"
	"crypto/md5"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
)

type zeros704 struct{}

func (zeros704) Read(b []byte) (int, error) { clear(b); return len(b), nil }
func TestTools704Streaming(t *testing.T) {
	for _, scenario := range []string{"empty", "exact", "large", "short", "long", "checksum", "cancel", "access", "parent", "quota", "redirect", "session redirect", "range"} {
		t.Run(scenario, func(t *testing.T) {
			size := int64(chunk704 * 2)
			if scenario == "empty" {
				size = 0
			}
			if scenario == "exact" {
				size = chunk704 * 5
			}
			if scenario == "large" {
				size = 256<<20 + 123
			}
			sum := md5.New()
			io.CopyN(sum, zeros704{}, size)
			checksum := fmt.Sprintf("%x", sum.Sum(nil))
			if scenario == "checksum" {
				checksum = strings.Repeat("0", 32)
			}
			var committed, aborted bool
			var sent int64
			reads, auth := 0, 0
			var cancel context.CancelFunc
			ctx, c := client704(t, func(r *http.Request) (*http.Response, error) {
				if r.URL.Host != "www.googleapis.com" {
					t.Fatal("unsafe redirect")
				}
				switch r.URL.Path {
				case "/drive/v3/files/scope":
					return driveReply(200, strings.Replace(fixtureRoot704, `"canListChildren"`, `"canAddChildren":true,"canListChildren"`, 1))
				case "/drive/v3/files/file":
					reads++
					data := strings.Replace(fixtureFile704, `"canDownload"`, `"canCopy":true,"canDownload"`, 1)
					if scenario == "parent" && reads == 3 {
						data = strings.Replace(data, "scope", "elsewhere", 1)
					}
					return driveReply(200, data)
				case "/drive/v3/files/elsewhere":
					return driveReply(404, "")
				case "/drive/v3/files/file/revisions/1":
					if r.URL.Query().Get("alt") != "media" {
						return driveReply(200, fmt.Sprintf(`{"id":"1","keepForever":true,"size":"%d","mimeType":"text/plain","md5Checksum":"%s"}`, size, checksum))
					}
					if scenario == "redirect" {
						res, _ := driveReply(302, "")
						res.Header.Set("Location", "https://example.invalid")
						return res, nil
					}
					n := size
					if scenario == "short" {
						n--
					}
					if scenario == "long" {
						n++
					}
					return &http.Response{StatusCode: 200, Body: io.NopCloser(io.LimitReader(zeros704{}, n))}, nil
				case "/upload/drive/v3/files":
					switch r.Method {
					case "POST":
						b, _ := io.ReadAll(r.Body)
						if !strings.Contains(string(b), `"parents":["scope"]`) || r.Header.Get("If-Match") != "" {
							t.Fatal(string(b))
						}
						res, _ := driveReply(200, "")
						location := "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=fake"
						if scenario == "session redirect" {
							location = "https://example.invalid/upload/drive/v3/files?uploadType=resumable&upload_id=fake"
						}
						res.Header.Set("Location", location)
						return res, nil
					case "DELETE":
						aborted = true
						return driveReply(204, "")
					case "PUT":
						n, _ := io.Copy(io.Discard, r.Body)
						expectedRange := ""
						if size > 0 {
							expectedRange = fmt.Sprintf("bytes %d-%d/%d", sent, sent+n-1, size)
						}
						if n > chunk704 || n != r.ContentLength || r.Header.Get("Content-Range") != expectedRange {
							t.Fatal(n, sent)
						}
						if scenario == "quota" {
							return driveReply(429, "")
						}
						sent += n
						if sent < size {
							if scenario == "cancel" {
								cancel()
							}
							res, _ := driveReply(308, "")
							if scenario != "range" {
								res.Header.Set("Range", fmt.Sprintf("bytes=0-%d", sent-1))
							}
							return res, nil
						}
						committed = true
						return driveReply(200, fmt.Sprintf(`{"id":"copy","size":"%d","parents":["scope"],"headRevisionId":"1","md5Checksum":"%s"}`, size, checksum))
					}
				}
				t.Fatal(r.Method, r.URL.Path)
				return nil, nil
			})
			ctx, cancel = context.WithCancel(ctx)
			defer cancel()
			q := Tools704Request{ID: "file", Revision: "1", Head: "2", Confirm: "Budget", Parent: "scope", Copy: true, Authorize: func(context.Context) error {
				auth++
				if scenario == "access" && auth == 2 {
					return ErrDenied
				}
				return nil
			}}
			_, err := c.Tools704(ctx, []byte(settings704), "restore", q)
			ok := scenario == "empty" || scenario == "exact" || scenario == "large"
			if (err == nil) != ok || committed != ok || aborted != (!ok && !strings.Contains(scenario, "redirect")) {
				t.Fatal(err, sent, committed, aborted)
			}
		})
	}
}
