package main

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/gofiber/fiber/v3/middleware/compress"
)

func TestCategoryStreamCompression(t *testing.T) {
	api := fiber.New()
	api.Use(compress.New(compress.Config{Next: skipCompression}))
	api.Get("/*", func(c fiber.Ctx) error { return c.SendString(strings.Repeat("progress", 1024)) })
	for _, path := range []string{"/v1/workspaces/x/drive/categories/status", "/v1/workspaces/x/drive/categories"} {
		req := httptest.NewRequest("GET", path, nil)
		req.Header.Set("Accept-Encoding", "gzip, deflate, br, zstd")
		res, err := api.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if (res.Header.Get("Content-Encoding") == "") != strings.HasSuffix(path, "/status") {
			t.Fatal(path, res.Header)
		}
	}
}
