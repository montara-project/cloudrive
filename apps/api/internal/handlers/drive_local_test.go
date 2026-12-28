package handlers

import (
	"io"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
)

func TestLocalHTTP(t *testing.T) {
	root := t.TempDir()
	t.Setenv("LOCAL_STORAGE_ROOT", root)
	if err := os.Mkdir(filepath.Join(root, "account"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "account", "text.txt"), []byte("abcdef"), 0600); err != nil {
		t.Fatal(err)
	}
	conn, err := connectors.NewLocalConnector(connectors.Credentials{"subfolder": "account"})
	if err != nil {
		t.Fatal(err)
	}
	app := fiber.New()
	app.Get("/", func(c fiber.Ctx) error { return executeDrive(c, conn.(connectors.DriveEditor), "download") })
	for _, tc := range []struct {
		suffix, header     string
		code               int
		contentRange, body string
	}{
		{"", "bytes=2-4", 206, "bytes 2-4/6", "cde"},
		{"&stale=true", "bytes=1-2", 200, "", "abcdef"},
		{"", "bytes=6-", 416, "bytes */6", ""},
		{"&preview=true", "", 200, "", "abcdef"},
	} {
		req := httptest.NewRequest("GET", "/?key=text.txt"+tc.suffix, nil)
		req.Header.Set("Range", tc.header)
		if tc.suffix == "&stale=true" {
			req.Header.Set("If-Range", `"old"`)
		}
		res, err := app.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		data, err := io.ReadAll(res.Body)
		res.Body.Close()
		if err != nil || res.StatusCode != tc.code || res.Header.Get("Content-Range") != tc.contentRange || tc.body != "" && string(data) != tc.body {
			t.Errorf("%+v got %d %v %q %v", tc, res.StatusCode, res.Header, data, err)
		}
	}
}
