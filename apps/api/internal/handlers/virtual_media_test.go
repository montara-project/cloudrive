package handlers

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func TestVirtualPoolPreviewPostgres(t *testing.T) {
	f := setupVirtual(t)
	var got virtualReply
	f.do(f.ws, "POST", "", fiber.Map{"name": "Media", "members": []fiber.Map{{"account_id": f.owner}}}, 201, &got)
	id := "/" + got.Data.ID.String()
	f.pool.files["docs/a & b.flac"] = []byte("fLaC" + strings.Repeat("x", 2000))
	f.pool.files["note.md"] = []byte("# hi")
	f.pool.files["fake.png"] = []byte("<html>not a png</html>")
	f.pool.files["fake.mp3"] = []byte("<html>not audio</html>")
	song := "key=" + url.QueryEscape("docs/a & b.flac")

	seek := func(target, byteRange string) (int, string, string) {
		t.Helper()
		req := httptest.NewRequest("GET", target, nil)
		req.Header.Set("Range", byteRange)
		res, err := f.api.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		return res.StatusCode, res.Header.Get("Content-Range"), res.Header.Get("Content-Type")
	}
	song = "/" + f.ws.String() + "/virtual-pools" + id + "/download?preview=true&" + song
	if status, span, kind := seek(song, "bytes=1000-1009"); status != 206 || span != "bytes 1000-1009/2004" || kind != "audio/flac" {
		t.Fatal(status, span, kind)
	}
	f.pool.files["docs/a & b.flac"] = []byte("fLaC" + strings.Repeat("y", 3000))
	if status, _, _ := seek(song, "bytes=1000-1009"); status != 409 {
		t.Fatal("replaced file was not refused", status)
	}
	if status, span, _ := seek(song, "bytes=1000-1009"); status != 206 || span != "bytes 1000-1009/3004" {
		t.Fatal(status, span)
	}

	if raw, _ := f.do(f.ws, "GET", id+"/download?preview=true&key=note.md", nil, 200, nil); raw != "# hi" {
		t.Fatal(raw)
	}
	f.do(f.ws, "GET", id+"/download?preview=true&key=fake.png", nil, 415, nil)
	f.do(f.ws, "GET", id+"/download?preview=true&stream=true&key=fake.mp3", nil, 415, nil)
	f.do(f.ws, "GET", id+"/download?preview=true&stream=true&key=gone.mp3", nil, 404, nil)
	f.do(f.ws, "GET", id+"/media-url?key=note.md", nil, 400, nil)
}

// The signed link plays without a bearer token and covers one file only.
func TestVirtualPoolMediaURLPostgres(t *testing.T) {
	f := setupVirtual(t)
	var got virtualReply
	f.do(f.ws, "POST", "", fiber.Map{"name": "Media", "members": []fiber.Map{{"account_id": f.owner}}}, 201, &got)
	f.pool.files["a b.flac"] = []byte("fLaC12345678")
	f.app.Config.App.Secret = "secret"
	h := &virtualAPI{app: f.app, open: func(_ context.Context, _ *app.Application, _, _ uuid.UUID) (connectors.Connector, error) {
		return f.pool, nil
	}}
	api := fiber.New(fiber.Config{ErrorHandler: statusHandler})
	api.Use(MaskMediaToken)
	h.register(api.Group("/v1/workspaces"), func(c fiber.Ctx) error {
		if c.Get("Authorization") != "" {
			lib.ContextSetUID(c, f.uid)
		}
		return c.Next()
	})
	req := httptest.NewRequest("GET", "/v1/workspaces/"+f.ws.String()+"/virtual-pools/"+got.Data.ID.String()+"/media-url?key=a%20b.flac", nil)
	req.Header.Set("Authorization", "Bearer x")
	res, err := api.Test(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var out struct{ Data struct{ URL string } }
	if err := json.NewDecoder(res.Body).Decode(&out); err != nil || res.StatusCode != 200 {
		t.Fatal(res.StatusCode, err)
	}
	if res, body := getMedia(t, api, out.Data.URL, "bytes=5-"); res.StatusCode != 206 || body != "2345678" {
		t.Fatal(res.StatusCode, body)
	}
	if res, _ := getMedia(t, api, strings.Replace(out.Data.URL, "a+b.flac", "other.flac", 1), ""); res.StatusCode != 401 {
		t.Fatal("link reused for another file", res.StatusCode)
	}
}
