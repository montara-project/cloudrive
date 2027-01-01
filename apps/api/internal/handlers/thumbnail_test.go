package handlers

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type thumbnailEditor struct {
	data string
	err  error
	op   connectors.DriveOperation
}

func (e *thumbnailEditor) Drive(_ context.Context, op connectors.DriveOperation) (io.ReadCloser, connectors.Object, error) {
	e.op = op
	if e.err != nil {
		return nil, connectors.Object{}, e.err
	}
	return io.NopCloser(strings.NewReader(e.data)), connectors.Object{ID: op.ID, Key: "thumbnail", Size: -1}, nil
}

func TestSignThumbnails(t *testing.T) {
	owner := categoryOwner{uuid.New(), uuid.New()}
	now := time.Date(2026, 5, 1, 1, 0, 0, 0, time.UTC)
	sign := func(now time.Time, change func(*DriveEntry)) string {
		f := DriveEntry{ID: "g1", Name: "a b.jpg", Prefix: "dir/", ProviderSlug: "google_drive", AccountID: "acc", Source: "my_drive", LastModified: now.Truncate(24 * time.Hour)}
		change(&f)
		data := []categoryEntry{{DriveEntry: f, Prefix: f.Prefix}}
		signThumbnails("secret", owner, data, now)
		return data[0].ThumbnailURL
	}
	same := func(*DriveEntry) {}
	first := sign(now, same)
	if !strings.Contains(first, "key=dir%2Fa+b.jpg") || first != sign(now.Add(22*time.Hour), same) {
		t.Fatal("URL must stay the same for the day", first)
	}
	if first == sign(now, func(f *DriveEntry) { f.LastModified = f.LastModified.Add(time.Second) }) {
		t.Fatal("a changed file kept its URL")
	}
	if got := sign(now, func(f *DriveEntry) { f.Source, f.Name = "shared_with_me", "a/b.jpg" }); !strings.Contains(got, "key=g1") || !strings.Contains(got, "read_path=g1") {
		t.Fatal("shared file must be read by ID", got)
	}
	for name, change := range map[string]func(*DriveEntry){
		"no download":    func(f *DriveEntry) { f.NoDownload = true },
		"unlinked":       func(f *DriveEntry) { f.Source = "unlinked" },
		"other provider": func(f *DriveEntry) { f.ProviderSlug = "r2" },
		"no id":          func(f *DriveEntry) { f.ID = "" },
		"bad path":       func(f *DriveEntry) { f.Name = ".." },
	} {
		if got := sign(now, change); got != "" {
			t.Errorf("%s: signed %s", name, got)
		}
	}
}

func TestThumbnailRoute(t *testing.T) {
	h, uid, ws := signedMediaApp(t)
	editor := &thumbnailEditor{}
	api := fiber.New(fiber.Config{ErrorHandler: statusHandler})
	api.Use(MaskMediaToken)
	api.Get("/v1/workspaces/:wsId/drive/:accountId/media", MediaAuthorization("secret"), h.driveAction("download", func(context.Context, uuid.UUID, uuid.UUID) (connectors.DriveEditor, error) {
		return editor, nil
	}))
	// A video name must still return its picture, not a media stream.
	file := DriveEntry{ID: "g1", Name: "clip.mp4", ProviderSlug: "google_drive", AccountID: uuid.NewString(), LastModified: time.UnixMilli(1234)}
	link := func(f DriveEntry) string {
		data := []categoryEntry{{DriveEntry: f}}
		signThumbnails("secret", categoryOwner{uid, ws}, data, time.Now())
		return data[0].ThumbnailURL
	}
	get := func(target, etag string) (*http.Response, string) {
		t.Helper()
		req := httptest.NewRequest("GET", target, nil)
		req.Header.Set("If-None-Match", etag)
		res, err := api.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		body, err := io.ReadAll(res.Body)
		if err != nil {
			t.Fatal(err)
		}
		return res, string(body)
	}
	const cached, png = "private, max-age=86400, immutable", "\x89PNG\r\n\x1a\n"
	signed := link(file)
	unversioned := file
	unversioned.LastModified = time.Time{}
	for _, tc := range []struct {
		name, target, match, data string
		err                       error
		status                    int
		cache, etag               string
	}{
		{"fresh", signed, "", png, nil, 200, cached, `"1234"`},
		{"revalidated", signed, `"1234"`, png, nil, 304, cached, `"1234"`},
		{"changed", signed, `"1"`, png, nil, 200, cached, `"1234"`},
		{"unversioned", link(unversioned), "", png, nil, 200, "private, no-store", ""},
		{"not a picture", signed, "", "<svg/>", nil, 415, "private, no-store", ""},
		{"download turned off", signed, `"1234"`, png, connectors.ErrDenied, 403, "private, no-store", ""},
		{"tampered version", strings.Replace(signed, "v=1234", "v=1235", 1), "", png, nil, 401, "private, no-store", ""},
	} {
		editor.data, editor.err = tc.data, tc.err
		res, body := get(tc.target, tc.match)
		if res.StatusCode != tc.status || res.Header.Get("Cache-Control") != tc.cache || res.Header.Get("ETag") != tc.etag {
			t.Errorf("%s: %d %v", tc.name, res.StatusCode, res.Header)
		}
		if tc.status == 200 && (body != png || res.Header.Get("Content-Type") != "image/png" || res.Header.Get("X-Content-Type-Options") != "nosniff" || res.Header.Get("Cross-Origin-Resource-Policy") != "cross-origin") {
			t.Errorf("%s: %q %v", tc.name, body, res.Header)
		}
	}
	if !editor.op.Thumbnail || editor.op.ID != "g1" {
		t.Fatal(editor.op)
	}
	editor.data, editor.err = png, nil
	if _, err := h.app.DB.Exec("DELETE FROM organization_members"); err != nil {
		t.Fatal(err)
	}
	if res, _ := get(signed, `"1234"`); res.StatusCode != 403 || res.Header.Get("Cache-Control") != "private, no-store" {
		t.Fatal("former member kept access", res.StatusCode, res.Header)
	}
}
