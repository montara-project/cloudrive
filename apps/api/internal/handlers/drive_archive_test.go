package handlers

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"encoding/base64"
	"io"
	"net/http/httptest"
	"strings"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
)

func TestArchivePreview(t *testing.T) {
	var buf bytes.Buffer
	tw := tar.NewWriter(&buf)
	if err := tw.WriteHeader(&tar.Header{Name: "../report.js", Size: 6, Mode: 0600}); err != nil {
		t.Fatal(err)
	}
	if _, err := tw.Write([]byte("hidden")); err != nil {
		t.Fatal(err)
	}
	if err := tw.Close(); err != nil {
		t.Fatal(err)
	}
	compress := func(data string) string {
		var out bytes.Buffer
		z := gzip.NewWriter(&out)
		if _, err := z.Write([]byte(data)); err != nil {
			t.Fatal(err)
		}
		if err := z.Close(); err != nil {
			t.Fatal(err)
		}
		return out.String()
	}
	gz := compress(buf.String())
	bz, _ := base64.StdEncoding.DecodeString("QlpoOTFBWSZTWRkxZT0AAACBAAJEoAAhmmgzTQczi7kinChIDJiynoA=")
	for _, tc := range []struct {
		name, data, want string
		status           int
	}{
		{"a.tar", buf.String(), "../report.js", 200},
		{"a.tar.gz", gz, "../report.js", 200},
		{"a.tgz", gz, "../report.js", 200},
		{"a.log.gz", compress("hello"), "hello", 200},
		{"a.txt.bz2", string(bz), "hello", 200},
		{"bad.tgz", gz[:len(gz)-2], "", 415},
		{"bad.tar", "fake", "", 415},
		{"binary.gz", compress("ab\x00c"), "", 415},
		{"large.gz", compress(strings.Repeat("x", archiveTextLimit+1)), "", 415},
	} {
		t.Run(tc.name, func(t *testing.T) {
			editor := &previewEditor{obj: connectors.Object{Key: tc.name, Size: -1}, data: tc.data}
			api := fiber.New()
			api.Get("/", func(c fiber.Ctx) error { return executeDrive(c, editor, "download") })
			res, err := api.Test(httptest.NewRequest("GET", "/?preview=true&key="+tc.name, nil))
			if err != nil {
				t.Fatal(err)
			}
			defer res.Body.Close()
			data, err := io.ReadAll(res.Body)
			if err != nil || res.StatusCode != tc.status || tc.status == 200 && (res.Header.Get("Content-Type") != "text/plain" || !strings.Contains(string(data), tc.want) || bytes.Contains(data, []byte("hidden"))) {
				t.Fatal(err, res.StatusCode, res.Header, len(data))
			}
		})
	}
}
