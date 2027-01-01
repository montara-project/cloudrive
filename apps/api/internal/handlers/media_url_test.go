package handlers

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/repositories"
	"github.com/gofiber/fiber/v3"
	"github.com/gofiber/fiber/v3/middleware/logger"
	"github.com/google/uuid"
)

func statusHandler(c fiber.Ctx, err error) error {
	status, _ := apperr.From(err)
	return c.SendStatus(status)
}

func getMedia(t *testing.T, api *fiber.App, target, byteRange string) (*http.Response, string) {
	t.Helper()
	req := httptest.NewRequest("GET", target, nil)
	if byteRange != "" {
		req.Header.Set("Range", byteRange)
	}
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

func TestSignedMediaURLVerification(t *testing.T) {
	now, user := time.Now(), uuid.New()
	query := url.Values{"key": {"dir/a b.mp4"}, "id": {"file"}, "read_path": {"root/x"}}
	const path = "/v1/workspaces/w/drive/a/media"
	raw, token, _ := strings.Cut(strings.TrimPrefix(signMediaURL("secret", user, path, query, now), path+"?"), "&"+mediaURLParam+"=")
	parts := strings.Split(token, ".")
	if got, ok := verifyMediaURL("secret", token, path, raw, now.Add(mediaURLTTL-time.Second)); !ok || got != user {
		t.Fatal("valid token rejected")
	}
	for name, tc := range map[string]struct {
		secret, token, path, query string
		now                        time.Time
	}{
		"expired":         {"secret", token, path, raw, now.Add(mediaURLTTL)},
		"other secret":    {"other", token, path, raw, now},
		"no secret":       {"", token, path, raw, now},
		"missing":         {"secret", "", path, raw, now},
		"bad signature":   {"secret", token[:len(token)-2] + "!!", path, raw, now},
		"other user":      {"secret", uuid.NewString() + "." + parts[1] + "." + parts[2], path, raw, now},
		"extended expiry": {"secret", parts[0] + ".99999999999." + parts[2], path, raw, now},
		"other account":   {"secret", token, "/v1/workspaces/w/drive/b/media", raw, now},
		"other route":     {"secret", token, "/v1/workspaces/w/drive/a/download", raw, now},
		"other file":      {"secret", token, path, strings.Replace(raw, "id=file", "id=other", 1), now},
		"other read path": {"secret", token, path, strings.Replace(raw, "root", "else", 1), now},
		"added parameter": {"secret", token, path, raw + "&thumbnail=true", now},
		"broken query":    {"secret", token, path, raw + "&x=%zz", now},
	} {
		if _, ok := verifyMediaURL(tc.secret, tc.token, tc.path, tc.query, tc.now); ok {
			t.Errorf("%s accepted", name)
		}
	}
}

func signedMediaApp(t *testing.T) (h s3GatewayHandler, uid, ws uuid.UUID) {
	t.Helper()
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	db.SetMaxOpenConns(1)
	uid, ws = uuid.New(), uuid.New()
	org := uuid.New()
	for _, q := range []struct {
		sql  string
		args []any
	}{
		{"CREATE TABLE workspaces(id TEXT,organization_id TEXT,name TEXT,slug TEXT,description TEXT,created_by TEXT,deleted_at TIMESTAMP,created_at TIMESTAMP,updated_at TIMESTAMP)", nil},
		{"CREATE TABLE organization_members(id TEXT,organization_id TEXT,user_id TEXT,role TEXT,created_at TIMESTAMP,updated_at TIMESTAMP)", nil},
		{"INSERT INTO workspaces VALUES(?,?,'test','test',NULL,?,NULL,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", []any{ws, org, uid}},
		{"INSERT INTO organization_members VALUES(?,?,?,'member',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", []any{uuid.New(), org, uid}},
	} {
		if _, err = db.Exec(q.sql, q.args...); err != nil {
			t.Fatal(err)
		}
	}
	application := &app.Application{DB: db}
	application.Config.App.Secret = "secret"
	application.Repositories = repositories.New(application.Config.App, db, nil)
	return s3GatewayHandler{app: application}, uid, ws
}

func TestSignedMediaRoute(t *testing.T) {
	h, uid, ws := signedMediaApp(t)
	account := uuid.New()
	var logs bytes.Buffer
	api := fiber.New(fiber.Config{ErrorHandler: statusHandler})
	api.Use(MaskMediaToken)
	api.Use(func(c fiber.Ctx) error {
		if strings.Contains(c.OriginalURL(), mediaURLParam) || c.Query(mediaURLParam) != "" {
			t.Error("token visible to later middleware")
		}
		return c.Next()
	})
	api.Use(logger.New(logger.Config{Format: "${url} ${queryParams} ${error}\n", Stream: &logs}))
	signedIn := func(c fiber.Ctx) error {
		if c.Get("Authorization") != "" {
			lib.ContextSetUID(c, uid)
		}
		return c.Next()
	}
	const base = "/v1/workspaces/:wsId/drive/:accountId"
	api.Get(base+"/media-url", signedIn, h.DriveMediaURL)
	api.Get(base+"/media", MediaAuthorization("secret"), h.driveAction("download", func(_ context.Context, w, a uuid.UUID) (connectors.DriveEditor, error) {
		if w != ws || a != account {
			t.Error("unexpected account access")
		}
		return mediaEditor{"fLaC12345678"}, nil
	}))

	issue := func(key string, auth bool) (int, string) {
		req := httptest.NewRequest("GET", fmt.Sprintf("/v1/workspaces/%s/drive/%s/media-url?id=same&key=%s", ws, account, url.QueryEscape(key)), nil)
		if auth {
			req.Header.Set("Authorization", "Bearer x")
		}
		res, err := api.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var out struct {
			Data struct {
				URL string `json:"url"`
			} `json:"data"`
		}
		_ = json.NewDecoder(res.Body).Decode(&out)
		return res.StatusCode, out.Data.URL
	}
	if status, _ := issue("a.flac", false); status != 401 {
		t.Fatal("issued without a session", status)
	}
	if status, _ := issue("a.pdf", true); status != 400 {
		t.Fatal("issued for a non-media file", status)
	}
	status, signed := issue("dir/a & b+c.flac", true)
	if status != 200 || signed == "" {
		t.Fatal(status, signed)
	}
	res, body := getMedia(t, api, signed, "bytes=5-")
	if res.StatusCode != 206 || body != "2345678" {
		t.Fatal(res.StatusCode, body)
	}
	for name, want := range map[string]string{
		"Accept-Ranges": "bytes", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
		"Content-Range": "bytes 5-11/12", "Content-Type": "audio/flac", "Cross-Origin-Resource-Policy": "cross-origin",
	} {
		if got := res.Header.Get(name); got != want {
			t.Errorf("%s: %q", name, got)
		}
	}
	unsigned, token, _ := strings.Cut(signed, "&"+mediaURLParam+"=")
	for name, target := range map[string]string{
		"missing":       unsigned,
		"tampered file": strings.Replace(signed, "id=same", "id=other", 1),
		"other account": strings.Replace(signed, account.String(), uuid.NewString(), 1),
	} {
		if res, _ := getMedia(t, api, target, ""); res.StatusCode != 401 {
			t.Errorf("%s: %d", name, res.StatusCode)
		}
	}
	if strings.Contains(logs.String(), token) || logs.Len() == 0 {
		t.Error("token logged, or nothing logged")
	}
	if _, err := h.app.DB.Exec("DELETE FROM organization_members"); err != nil {
		t.Fatal(err)
	}
	if res, _ := getMedia(t, api, signed, "bytes=5-"); res.StatusCode != 403 {
		t.Fatal("former member kept access", res.StatusCode)
	}
}

type countingEditor struct {
	data   string
	obj    connectors.Object
	ranges []string
}

func (e *countingEditor) Drive(_ context.Context, op connectors.DriveOperation) (io.ReadCloser, connectors.Object, error) {
	e.ranges = append(e.ranges, op.Range)
	obj := e.obj
	obj.Key, obj.Size = op.Key, int64(len(e.data))
	start, end, ok := connectors.MediaRange(op.Range, obj.Size)
	if !ok {
		return nil, obj, connectors.ErrInvalidPath
	}
	return io.NopCloser(strings.NewReader(e.data[start : end+1])), obj, nil
}

func TestMediaHeaderCache(t *testing.T) {
	data := "fLaC" + strings.Repeat("x", 2000)
	for name, change := range map[string]func(*countingEditor){
		"etag":     func(e *countingEditor) { e.obj.ETag = "v2" },
		"size":     func(e *countingEditor) { e.data += "y" },
		"modified": func(e *countingEditor) { e.obj.LastModified = e.obj.LastModified.Add(time.Second) },
		"id":       func(e *countingEditor) { e.obj.ID = "other" },
	} {
		t.Run(name, func(t *testing.T) {
			editor := &countingEditor{data: data, obj: connectors.Object{ID: "file", ETag: "v1", LastModified: time.Unix(1, 0)}}
			api := fiber.New(fiber.Config{ErrorHandler: statusHandler})
			api.Get("/:accountId", func(c fiber.Ctx) error { return executeDrive(c, editor, "download") })
			account := "/" + uuid.NewString()
			const query = "?preview=true&stream=true&key=a.flac&id=file"
			expect := func(target, byteRange string, status int, upstream ...string) {
				t.Helper()
				editor.ranges = nil
				res, body := getMedia(t, api, target, byteRange)
				if res.StatusCode != status || strings.Join(editor.ranges, ",") != strings.Join(upstream, ",") {
					t.Fatal(res.StatusCode, editor.ranges)
				}
				if status == 206 && (res.Header.Get("Content-Type") != "audio/flac" || int64(len(body)) != res.ContentLength) {
					t.Fatal(res.Header, len(body))
				}
			}
			expect(account+query, "bytes=1000-", 206, "bytes=0-511", "bytes=1000-")
			expect(account+query, "bytes=1500-", 206, "bytes=1500-")
			expect(account+query, "bytes=0-1", 206, "bytes=0-1")
			// Another account must not reuse the entry.
			expect("/"+uuid.NewString()+query, "bytes=1500-", 206, "bytes=0-511", "bytes=1500-")
			change(editor)
			expect(account+query, "bytes=1500-", 409, "bytes=1500-")
			expect(account+query, "bytes=1500-", 206, "bytes=0-511", "bytes=1500-")
		})
	}
}

func TestMediaCacheBounds(t *testing.T) {
	cache := &mediaCache{items: map[string]mediaMeta{}}
	for i := range mediaCacheMax + 50 {
		cache.put(fmt.Sprint(i), "audio/flac", connectors.Object{})
	}
	if _, ok := cache.get(fmt.Sprint(mediaCacheMax + 49)); !ok || len(cache.items) != mediaCacheMax {
		t.Fatal(ok, len(cache.items))
	}
	cache.items["old"] = mediaMeta{expires: time.Now().Add(-time.Second)}
	if _, ok := cache.get("old"); ok {
		t.Fatal("expired entry served")
	}
}
