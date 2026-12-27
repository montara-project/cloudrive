package handlers

import (
	"cloudrive/api/internal/lib/connectors"
	"context"
	"github.com/gofiber/fiber/v3"
	"io"
	"net/http/httptest"
	"strings"
	"testing"
)

type previewEditor struct {
	obj  connectors.Object
	data string
	ctx  context.Context
}

func (e *previewEditor) Drive(ctx context.Context, op connectors.DriveOperation) (io.ReadCloser, connectors.Object, error) {
	e.ctx = ctx
	return io.NopCloser(strings.NewReader(e.data)), e.obj, nil
}

func TestDrivePreview(t *testing.T) {
	for _, tc := range []struct {
		name, data string
		size       int64
		status     int
		mime       string
	}{
		{"fake.jpg", "%PDF-1.4", 8, 415, ""},
		{"html.png", "<html>test", 10, 415, ""},
		{"vector.png", "<svg/>", 6, 415, ""},
		{"file.svg", "<svg/>", 6, 415, ""},
		{"file.html", "<html>", 6, 415, ""},
		{"large.pdf", "%PDF-1.4", maxDrivePreview + 1, 413, ""},
		{"doc.pdf", "%PDF-1.4", -1, 200, "application/pdf"},
		{"image.PNG", "\x89PNG\r\n\x1a\n", 8, 200, "image/png"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			editor := &previewEditor{obj: connectors.Object{Key: tc.name, Size: tc.size, ContentType: "image/png"}, data: tc.data}
			api := fiber.New()
			api.Get("/", func(c fiber.Ctx) error { return executeDrive(c, editor, "download") })
			resp, err := api.Test(httptest.NewRequest("GET", "/?key=doc&preview=true", nil))
			if err != nil {
				t.Fatal(err)
			}
			defer resp.Body.Close()
			data, err := io.ReadAll(resp.Body)
			if err != nil || resp.StatusCode != tc.status {
				t.Fatal(err, resp.StatusCode, string(data))
			}
			if tc.status == 200 && (string(data) != tc.data || resp.Header.Get("Content-Type") != tc.mime || resp.Header.Get("X-Content-Type-Options") != "nosniff" || resp.Header.Get("Cache-Control") != "private, no-store") {
				t.Fatal(resp.Header, string(data))
			}
			if editor.ctx.Err() == nil {
				t.Fatal("provider not canceled")
			}
		})
	}
}
