package connectors

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestDriveFolderMarker(t *testing.T) {
	for _, b2 := range []bool{false, true} {
		t.Run(fmt.Sprintf("b2=%t", b2), func(t *testing.T) {
			var writes atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("X-Amz-Request-Id", "request")
				switch r.Method {
				case "HEAD":
					w.WriteHeader(404)
				case "GET":
					contents := ""
					if writes.Load() > 0 {
						contents = "<Contents><Key>photos/</Key><Size>0</Size></Contents>"
					}
					fmt.Fprintf(w, "<ListBucketResult>%s</ListBucketResult>", contents)
				case "PUT":
					if r.URL.Path != "/bucket/photos/" || r.Header.Get("Content-Type") != FolderType || (!b2 && r.Header.Get("If-None-Match") != "*") {
						t.Errorf("unexpected marker %s %s", r.URL.Path, r.Header.Get("Content-Type"))
					}
					writes.Add(1)
					w.Header().Set("ETag", `"marker"`)
				default:
					t.Errorf("unexpected method %s", r.Method)
				}
			}))
			defer server.Close()
			c := b2TestClient(t, strings.TrimPrefix(server.URL, "http://"), false)
			if !b2 {
				c.b2Drive = nil
			}
			for range 2 {
				if _, _, err := c.Drive(t.Context(), DriveOperation{Action: "folder", Key: "photos"}); err != nil {
					t.Fatal(err)
				}
			}
			if writes.Load() != 1 {
				t.Fatalf("got %d marker writes", writes.Load())
			}
		})
	}
}
