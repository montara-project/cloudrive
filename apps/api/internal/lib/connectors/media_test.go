package connectors

import (
	"io"
	"net/http"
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
