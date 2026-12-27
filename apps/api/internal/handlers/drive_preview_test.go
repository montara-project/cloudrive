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
		{"large-header.svg", `<svg xmlns="http://www.w3.org/2000/svg" title="` + strings.Repeat("a", 800) + `"/>`, -1, 200, "application/octet-stream"},
		{"file.html", "<html>", 6, 200, "text/plain"},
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

type mediaEditor struct{ data string }

func (e mediaEditor) Drive(_ context.Context, op connectors.DriveOperation) (io.ReadCloser, connectors.Object, error) {
	obj := connectors.Object{Key: op.Key, ID: "same", Size: int64(len(e.data))}
	data := e.data
	if op.Range != "" {
		start, end, ok := connectors.MediaRange(op.Range, obj.Size)
		if !ok {
			return nil, obj, connectors.ErrInvalidPath
		}
		data = data[start : end+1]
	}
	return io.NopCloser(strings.NewReader(data)), obj, nil
}
func TestMediaRanges(t *testing.T) {
	for _, tc := range []struct {
		value    string
		status   int
		cr, body string
	}{
		{"bytes=0-1", 206, "bytes 0-1/12", "fL"},
		{"bytes=5-", 206, "bytes 5-11/12", "2345678"},
		{"bytes=-4", 206, "bytes 8-11/12", "5678"},
		{"bytes=10-999", 206, "bytes 10-11/12", "78"},
		{"bytes=13-20", 416, "bytes */12", ""},
		{"bytes=0-2,4-5", 416, "bytes */12", ""},
		{"bytes=2-1", 416, "bytes */12", ""},
		{"", 200, "", "fLaC12345678"},
	} {
		t.Run(tc.value, func(t *testing.T) {
			api := fiber.New()
			api.Get("/", func(c fiber.Ctx) error { return executeDrive(c, mediaEditor{"fLaC12345678"}, "download") })
			req := httptest.NewRequest("GET", "/?preview=true&stream=true&key=audio.flac", nil)
			req.Header.Set("Range", tc.value)
			res, err := api.Test(req)
			if err != nil {
				t.Fatal(err)
			}
			defer res.Body.Close()
			b, err := io.ReadAll(res.Body)
			if err != nil || res.StatusCode != tc.status || res.Header.Get("Content-Range") != tc.cr || tc.status < 400 && (string(b) != tc.body || res.Header.Get("Content-Type") != "audio/flac" || res.Header.Get("Accept-Ranges") != "bytes") {
				t.Fatal(err, res.StatusCode, res.Header, string(b))
			}
		})
	}
}
func TestPreviewSignatures(t *testing.T) {
	for _, tc := range []struct{ ext, data, mime string }{
		{"svg", `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>`, "application/octet-stream"},
		{"svg", "<!DOCTYPE svg><svg/>", ""},
		{"html", "<script>alert(1)</script>", "text/plain"},
		{"ico", "\x00\x00\x01\x00", "image/x-icon"},
		{"bmp", "BM1234", "image/bmp"},
		{"avif", "\x00\x00\x00\x18ftypavif", "image/avif"},
		{"gif", "GIF89a", "image/gif"},
		{"jpg", "\xff\xd8\xff", "image/jpeg"},
		{"webp", "RIFF1234WEBPVP8 ", "image/webp"},
		{"json", "\x00", ""},
		{"zip", "PK\x03\x04", "application/zip"},
		{"docx", "<html>", ""},
		{"xlsx", "PK\x03\x04", "application/zip"},
		{"odt", "PK\x03\x04", "application/zip"},
	} {
		if got, _ := previewType(tc.ext, []byte(tc.data), false); got != tc.mime {
			t.Errorf("%s: %q", tc.ext, got)
		}
	}
	for ext, data := range map[string]string{"mp4": "1234ftypisom", "m4a": "1234ftypM4A ", "mov": "1234ftypqt  ", "wav": "RIFF1234WAVE", "mp3": "ID3", "ogg": "OggS\x00", "webm": "\x1a\x45\xdf\xa3", "flac": "fLaC"} {
		if mediaType(ext, []byte(data)) == "" || mediaType(ext, []byte("<script>")) != "" {
			t.Errorf("signature %s", ext)
		}
	}
	if mime, _ := previewType("", []byte("<svg/>"), true); mime != "" {
		t.Fatal("unsafe thumbnail")
	}
}

func TestAdditionalPreviewFormats(t *testing.T) {
	for _, tc := range []struct{ name, header, want string }{
		{"src/Dockerfile", "FROM example", "text/plain"},
		{"src/.gitignore", "dist", "text/plain"},
		{"note.ipynb", "{\"nbformat\":4,\"cells\":[]}", "text/plain"},
		{"note.ipynb", "{\x00", ""},
		{"data.geojson", "{}", "text/plain"},
		{"book.epub", "PK\x03\x04", "application/zip"},
		{"book.epub", "<script>", ""},
		{"slides.ppsx", "PK\x03\x04", "application/zip"},
		{"empty.zip", "PK\x05\x06", "application/zip"},
		{"a.jfif", "\xff\xd8\xff", "image/jpeg"},
		{"a.cur", "\x00\x00\x02\x00", "image/x-icon"},
		{"a.apng", "\x89PNG\r\n\x1a\n", "image/png"},
		{"a.png", "RIFF1234WEBPVP8 ", "image/webp"},
		{"a.png", "%PDF-1.4", ""},
	} {
		if got, _ := previewType(extension(tc.name), []byte(tc.header), false); got != tc.want {
			t.Errorf("%s: %q", tc.name, got)
		}
	}
	for ext, data := range map[string]string{"m4b": "1234ftypM4B ", "wave": "RIFF1234WAVE", "weba": "\x1a\x45\xdf\xa3"} {
		if !mediaExtension("audio."+ext) || !strings.HasPrefix(mediaType(ext, []byte(data)), "audio/") || mediaType(ext, []byte("<html>")) != "" {
			t.Errorf("unexpected audio signature %s", ext)
		}
	}
}
