package handlers

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func TestPublicLinkGuards(t *testing.T) {
	f := setupPools(t)
	h := NewPublicLinks(f.app)
	h.references = func(context.Context, models.StorageAccount) (connectors.FileReferences, error) {
		return &linkFile{currentID: "original"}, nil
	}
	f.api.Post("/:wsId/links", h.Create)
	f.api.Get("/:wsId/links", h.List)
	f.api.Use("/public", MaskPublicLink)
	f.api.Get("/public/metadata", h.Public(false))
	f.api.Get("/public/download", h.Public(true))
	do := func(method, path, auth, body string) (int, string) {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", auth)
		res, err := f.api.Test(req, fiber.TestConfig{})
		if err != nil {
			t.Error(err)
			return 0, ""
		}
		defer res.Body.Close()
		raw, _ := io.ReadAll(res.Body)
		return res.StatusCode, string(raw)
	}
	want := func(status int, method, path, auth, body string) string {
		t.Helper()
		got, raw := do(method, path, auth, body)
		if got != status {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, got, status, raw)
		}
		return raw
	}
	manage := "/" + f.ws.String() + "/links"
	create := func(guards string, status int) (token string, id uuid.UUID) {
		t.Helper()
		var out struct {
			Data struct {
				Token string
				Link  models.PublicLink
			}
		}
		raw := want(status, "POST", manage, "", `{"account_id":"`+f.owner.String()+`","key":"report.html","file_id":"original"`+guards+`}`)
		_ = json.Unmarshal([]byte(raw), &out)
		return out.Data.Token, out.Data.Link.ID
	}
	count := func(id uuid.UUID) (n int) {
		if err := f.db.QueryRow("SELECT download_count FROM public_links WHERE id=$1", id).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return
	}
	for _, bad := range []string{`,"password":"short"`, `,"password":"` + strings.Repeat("x", 129) + `"`, `,"max_downloads":0`, `,"max_downloads":100001`} {
		create(bad, 400)
	}

	const password = "corrèct horse"
	token, id := create(`,"password":"`+password+`","max_downloads":2`, 201)
	var hash string
	if err := f.db.QueryRow("SELECT password_hash FROM public_links WHERE id=$1", id).Scan(&hash); err != nil || strings.Contains(hash, "horse") || !linkPasswords.Verify(password, hash) {
		t.Fatal("password is not stored as a hash", err)
	}
	if list := want(200, "GET", manage, "", ""); strings.Contains(list, hash) || !strings.Contains(list, `"has_password":true`) || !strings.Contains(list, `"max_downloads":2`) {
		t.Fatal(list)
	}
	auth := func(p string) string {
		return "Share " + token + " " + base64.RawURLEncoding.EncodeToString([]byte(p))
	}
	for _, path := range []string{"/public/metadata", "/public/download"} {
		if strings.Contains(want(401, "GET", path, "Share "+token, ""), "report") || strings.Contains(want(403, "GET", path, auth("wrong password"), ""), "report") {
			t.Fatal("file name leaked")
		}
	}
	for range 3 { // reading the name is not a download
		want(200, "GET", "/public/metadata", auth(password), "")
	}
	if count(id) != 0 {
		t.Fatal("metadata or refused requests were counted")
	}
	var served, refused atomic.Int32
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			switch status, _ := do("GET", "/public/download", auth(password), ""); status {
			case 200:
				served.Add(1)
			case 410:
				refused.Add(1)
			}
		})
	}
	wg.Wait()
	if served.Load() != 2 || refused.Load() != 6 || count(id) != 2 {
		t.Fatalf("served %d, refused %d, counted %d", served.Load(), refused.Load(), count(id))
	}
	want(410, "GET", "/public/metadata", auth(password), "")
	want(401, "GET", "/public/metadata", "Share "+token, "")

	token, id = create("", 201)
	want(200, "GET", "/public/download", "Share "+token, "")
	want(200, "GET", "/public/download", auth("not needed"), "")
	if count(id) != 2 {
		t.Fatal("open link is not counted")
	}
	// A link that expires while the file is opened serves nothing.
	f.exec("UPDATE public_links SET created_at=now()-interval '2 days',expires_at=now()-interval '1 second' WHERE id=$1", id)
	if counted, err := h.repo.CountDownload(t.Context(), id); err != nil || counted || count(id) != 2 {
		t.Fatal("expired link was counted", counted, err)
	}
}
