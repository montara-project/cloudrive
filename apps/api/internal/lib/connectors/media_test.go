package connectors

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestGoogleRangeAndThumbnail(t *testing.T) {
	c := &gdriveConnector{}
	file := driveFile{ID: "stable", Size: 123}
	client := &http.Client{Transport: driveHTTP(func(r *http.Request) (*http.Response, error) {
		if r.URL.Path != "/drive/v3/files/stable" {
			t.Fatal(r.URL)
		}
		if r.URL.Query().Get("fields") == "thumbnailLink" {
			return driveReply(200, `{"thumbnailLink":"https://googleusercontent.com.invalid/file"}`)
		}
		if r.Header.Get("Range") != "bytes=120-122" {
			t.Fatal(r.Header)
		}
		res, _ := driveReply(206, "end")
		res.Header.Set("Content-Range", "bytes 120-122/123")
		return res, nil
	})}
	body, obj, err := c.mediaRange(t.Context(), client, DriveOperation{Range: "bytes=120-"}, file)
	if err != nil {
		t.Fatal(err)
	}
	data, _ := io.ReadAll(body)
	body.Close()
	if string(data) != "end" || obj.ID != file.ID || obj.Size != 123 {
		t.Fatal(obj)
	}
	if _, _, err := c.thumbnail(t.Context(), client, file); err == nil {
		t.Fatal("untrusted URL")
	}
	for _, v := range []string{"bytes=-0", "items=1-4", "bytes=--", "bytes=" + strings.Repeat("9", 60) + "-"} {
		if _, _, ok := MediaRange(v, 123); ok {
			t.Fatal(v)
		}
	}
}

func TestB2MediaIntegrity(t *testing.T) {
	for _, mode := range []string{"valid", "ignored", "offset", "stale", "short"} {
		t.Run(mode, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Last-Modified", "Mon, 02 Jan 2006 15:04:05 GMT")
				w.Header().Set("ETag", `"same"`)
				if r.Method == "HEAD" {
					w.Header().Set("Content-Length", "10")
					return
				}
				if r.Header.Get("Range") != "bytes=5-7" || r.Header.Get("If-Match") != `"same"` {
					t.Error(r.Header)
				}
				if mode == "ignored" {
					io.WriteString(w, "0123456789")
					return
				}
				part := "567"
				w.Header().Set("Content-Range", "bytes 5-7/10")
				switch mode {
				case "offset":
					w.Header().Set("Content-Range", "bytes 0-2/10")
				case "stale":
					w.Header().Set("ETag", `"changed"`)
				case "short":
					part = "56"
				}
				w.WriteHeader(206)
				io.WriteString(w, part)
			}))
			defer server.Close()
			c := b2TestClient(t, strings.TrimPrefix(server.URL, "http://"), false)
			body, obj, err := c.Drive(t.Context(), DriveOperation{Action: "download", Key: "audio track.flac", Range: "bytes=5-7"})
			if mode != "valid" {
				if err == nil {
					body.Close()
					t.Fatal("accepted inconsistent response")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			defer body.Close()
			data, err := io.ReadAll(body)
			if err != nil || string(data) != "567" || obj.Size != 10 {
				t.Fatal(err, obj, string(data))
			}
		})
	}
}
