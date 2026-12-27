package connectors

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestGoogleDuplicateDownload(t *testing.T) {
	for _, tc := range []struct {
		mode string
		want error
	}{
		{"second", nil}, {"later", nil}, {"range", nil}, {"thumbnail", nil},
		{"no-id", ErrCollision}, {"wrong-id", ErrMissing}, {"renamed", ErrMissing},
		{"ambiguous-parent", nil}, {"incomplete", ErrCollision}, {"cycle", ErrCollision},
		{"denied", ErrDenied}, {"revoked", ErrDenied}, {"write", ErrCollision}, {"outside", ErrMissing},
		{"range-conflict", ErrCollision}, {"range-revoked", ErrDenied}, {"provider", ErrCollision}, {"folder", ErrMissing},
	} {
		t.Run(tc.mode, func(t *testing.T) {
			ctx, c := metadataTest("scope", func(r *http.Request) (*http.Response, error) {
				q := r.URL.Query()
				if r.Method != "GET" {
					t.Fatal("unexpected mutation")
				}
				if tc.mode == "ambiguous-parent" && q.Get("alt") == "" {
					switch r.URL.Path {
					case "/drive/v3/files/scope":
						return driveReply(200, `{"id":"scope","mimeType":"application/vnd.google-apps.folder","trashed":false,"capabilities":{"canListChildren":true}}`)
					case "/drive/v3/files/other":
						return driveReply(200, `{"id":"other","name":"dir","parents":["scope"],"mimeType":"application/vnd.google-apps.folder","trashed":false,"capabilities":{"canListChildren":true}}`)
					case "/drive/v3/files/chosen":
						return driveReply(200, `{"id":"chosen","name":"same.txt","size":"3","parents":["other"],"mimeType":"text/plain","trashed":false,"capabilities":{"canDownload":true}}`)
					}
				}
				if r.URL.Path == "/drive/v3/files" {
					switch q.Get("q") {
					case "name = 'dir' and 'scope' in parents and trashed = false":
						if tc.mode == "ambiguous-parent" {
							return driveReply(200, `{"files":[{"id":"p"},{"id":"other"}]}`)
						}
						return driveReply(200, `{"files":[{"id":"p","mimeType":"application/vnd.google-apps.folder"}]}`)
					case "name = 'same.txt' and 'p' in parents and trashed = false":
						if tc.mode == "provider" {
							return driveReply(409, "")
						}
						if tc.mode == "cycle" || tc.mode == "later" && q.Get("pageToken") == "" {
							return driveReply(200, `{"nextPageToken":"next","files":[{"id":"first","name":"same.txt"}]}`)
						}
						if tc.mode == "outside" {
							return driveReply(200, `{"files":[]}`)
						}
						name, mime := "same.txt", "text/plain"
						if tc.mode == "renamed" {
							name = "other.txt"
						}
						if tc.mode == "folder" {
							mime = folderMime
						}
						return driveReply(200, fmt.Sprintf(`{"incompleteSearch":%t,"files":[{"id":"another","name":"same.txt"},{"id":"chosen","name":"%s","size":"3","mimeType":"%s","capabilities":{"canDownload":%t}}]}`, tc.mode == "incomplete", name, mime, tc.mode != "denied"))
					}
					t.Fatal("unscoped lookup")
				}
				if tc.mode == "thumbnail" && r.URL.Host == "img.googleusercontent.com" {
					return driveReply(200, "two")
				}
				if r.URL.Path != "/drive/v3/files/chosen" || tc.want != nil && tc.mode != "revoked" && !strings.HasPrefix(tc.mode, "range-") {
					t.Fatal("wrong object or forbidden read")
				}
				if tc.mode == "range-conflict" {
					return driveReply(409, "")
				}
				if tc.mode == "revoked" || tc.mode == "range-revoked" {
					return driveReply(403, "")
				}
				if tc.mode == "thumbnail" && q.Get("fields") == "thumbnailLink" {
					return driveReply(200, `{"thumbnailLink":"https://img.googleusercontent.com/t"}`)
				}
				if q.Get("alt") != "media" {
					t.Fatal("expected media")
				}
				if tc.mode == "range" {
					res, _ := driveReply(206, "two")
					res.Header.Set("Content-Range", "bytes 0-2/3")
					res.Header.Set("ETag", "revision")
					return res, nil
				}
				return driveReply(200, "two")
			})
			op := DriveOperation{Action: "download", Key: "dir/same.txt", ID: "chosen", Thumbnail: tc.mode == "thumbnail"}
			switch tc.mode {
			case "no-id":
				op.ID = ""
			case "wrong-id":
				op.ID = "different"
			case "write":
				op.Action = "trash"
			case "range", "range-conflict", "range-revoked":
				op.Range = "bytes=0-2"
			}
			b, obj, err := c.Drive(ctx, op)
			if !errors.Is(err, tc.want) {
				t.Fatalf("got %v, want %v", err, tc.want)
			}
			if err != nil {
				return
			}
			defer b.Close()
			data, _ := io.ReadAll(b)
			if string(data) != "two" || obj.ID != "chosen" || op.Range != "" && !strings.Contains(obj.ETag, "revision") {
				t.Fatal(obj)
			}
		})
	}
}
