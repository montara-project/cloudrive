package s3gateway

import (
	"context"
	"encoding/base64"
	"encoding/xml"
	"io"
	"maps"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// flatPool lists like S3: keys in byte order, one entry per page.
type flatPool struct{ *memPool }

func (p flatPool) ListObjects(_ context.Context, prefix, _, token string, _ int) (page connectors.ListPage, _ error) {
	after, _ := base64.RawURLEncoding.DecodeString(token)
	for _, key := range slices.Sorted(maps.Keys(p.files)) {
		rest, ok := strings.CutPrefix(key, prefix)
		if !ok {
			continue
		}
		entry := key
		if name, _, folder := strings.Cut(rest, "/"); folder {
			entry = prefix + name + "/"
		}
		if entry <= string(after) {
			continue
		}
		if len(page.Objects)+len(page.CommonPrefixes) == 1 {
			page.IsTruncated = true
			break
		}
		if entry != key || strings.HasSuffix(key, "/") && key != prefix {
			page.CommonPrefixes = append(page.CommonPrefixes, entry)
		} else {
			page.Objects = append(page.Objects, connectors.Object{Key: key, Size: int64(len(p.files[key])), ETag: "e"})
		}
		page.NextContinuationToken = base64.RawURLEncoding.EncodeToString([]byte(entry))
	}
	return page, nil
}

func TestWebDAVPool(t *testing.T) {
	ws, pool := uuid.New(), &memPool{files: map[string]string{
		"dav/a!": "1", "dav/a-b/x": "2", "dav/a.txt": "3", "dav/a/one": "4", "dav/a/": "", "dav/a//odd": "5", "dav/az": "6", "other": "7",
	}}
	repos := newFakeRepos()
	id, secret := addAccessKey(t, repos, ws)
	repos.buckets["team"] = &models.S3Bucket{WorkspaceID: ws, Name: "team", RootPrefix: "dav/", VirtualPoolID: uuid.NullUUID{UUID: uuid.New(), Valid: true}}
	app := fiber.New(fiber.Config{StreamRequestBody: true, RequestMethods: Methods})
	Register(app, &Service{Repos: repos, Pool: func(context.Context, *models.S3Bucket, uuid.UUID) (connectors.Connector, error) {
		return flatPool{pool}, nil
	}})
	do := func(method, path, body string, status int, headers ...string) string {
		t.Helper()
		req := httptest.NewRequest(method, DavPath+"/team"+path, strings.NewReader(body))
		req.SetBasicAuth(id, secret)
		req.Header.Set("Depth", "1")
		for i := 0; i < len(headers); i += 2 {
			req.Header.Set(headers[i], headers[i+1])
		}
		res, err := app.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		raw, _ := io.ReadAll(res.Body)
		if res.StatusCode != status {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, res.StatusCode, status, raw)
		}
		return string(raw)
	}
	hrefs := func(path string) (out []string) {
		for _, part := range strings.Split(do("PROPFIND", path, "", 207), "<D:href>")[1:] {
			href, _, _ := strings.Cut(part, "<")
			out = append(out, strings.TrimPrefix(href, DavPath+"/team"))
		}
		return
	}
	if got := hrefs(""); !slices.Equal(got, []string{"/", "/a%21", "/a-b/", "/a.txt", "/a/", "/az"}) {
		t.Fatalf("%q", got)
	}
	// "a/" sorts after "a!", "a-b/" and "a.txt", so the lookup has to go on.
	if got := hrefs("/a"); !slices.Equal(got, []string{"/a/", "/a/one"}) {
		t.Fatalf("%q", got)
	}
	do("PROPFIND", "/a.tx", "", 404)
	do("MKCOL", "/new", "", 201)
	do("PUT", "/new/f", "data", 201)
	if _, ok := pool.files["dav/new/"]; !ok || pool.files["dav/new/f"] != "data" {
		t.Fatal(pool.files)
	}
	do("DELETE", "/new", "", 403)
	for _, name := range []string{"If", "If-Match", "If-None-Match", "If-Unmodified-Since"} {
		do("DELETE", "/new/f", "", 501, name, `"old"`)
	}
	if pool.files["dav/new/f"] != "data" {
		t.Fatal("a conditional delete removed the file")
	}
	do("DELETE", "/new/f", "", 204)

	do("HEAD", "", "", 200)
	do("HEAD", "/", "", 200)
	do("HEAD", "/a/", "", 200)
	do("HEAD", "/nope/", "", 404)
	do("HEAD", "/a.txt/", "", 404)

	ask := func(n int) string {
		return `<propfind xmlns="DAV:"><prop>` + strings.Repeat("<getetag/>", n) + `</prop></propfind>`
	}
	do("PROPFIND", "/a", ask(davMaxProps), 207)
	do("PROPFIND", "/a", ask(davMaxProps+1), 400)
	pool.err = connectors.ErrPoolStorageFull
	do("PUT", "/new/f", "data", 507)

	// The S3 side does not take the new methods for anything else.
	req := httptest.NewRequest("PROPFIND", "/team", nil)
	if res, err := app.Test(req); err != nil || res.StatusCode != 403 {
		t.Fatal(res.StatusCode, err)
	}
}

func TestWebDAVMultistatusLimit(t *testing.T) {
	entries := slices.Repeat([]davEntry{{name: "a&b", href: "/a%26b"}}, 50)
	q := davQuery{names: []xml.Name{{Space: "x:", Local: strings.Repeat("n", 1000)}}}
	body, err := multistatus(entries, q, 1<<20)
	if err != nil || xml.Unmarshal(body, new(struct{})) != nil || strings.Count(string(body), "<D:response>") != 50 {
		t.Fatal(err, string(body))
	}
	if body, err = multistatus(entries, q, 10000); err != errDavTooLarge || body != nil {
		t.Fatal(err, len(body))
	}
}
