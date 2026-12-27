package handlers

import (
	"io"
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v3"
)

type rangedEditor struct{ mediaEditor }

func (rangedEditor) SupportsDownloadRange() bool { return true }

func TestDriveAttachmentRanges(t *testing.T) {
	api := fiber.New()
	api.Get("/", func(c fiber.Ctx) error {
		return executeDrive(c, rangedEditor{mediaEditor{"0123456789"}}, "download")
	})
	for _, tc := range []struct {
		value              string
		status             int
		contentRange, body string
	}{
		{"", 200, "", "0123456789"},
		{"bytes=2-4", 206, "bytes 2-4/10", "234"},
		{"bytes=-2", 206, "bytes 8-9/10", "89"},
		{"bytes=12-", 416, "bytes */10", ""},
	} {
		req := httptest.NewRequest("GET", "/?key=notes.txt", nil)
		req.Header.Set("Range", tc.value)
		res, err := api.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		b, err := io.ReadAll(res.Body)
		res.Body.Close()
		if err != nil || res.StatusCode != tc.status || res.Header.Get("Content-Range") != tc.contentRange || res.Header.Get("Accept-Ranges") != "bytes" || tc.status < 400 && string(b) != tc.body {
			t.Fatalf("%s: %v %d %v", tc.value, err, res.StatusCode, res.Header)
		}
	}
}
