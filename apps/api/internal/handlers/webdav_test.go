package handlers

import (
	"encoding/xml"
	"io"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"cloudrive/api/internal/handlers/s3gateway"
	"cloudrive/api/internal/models"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// WebDAV over a real local account, with keys and buckets from Postgres.
func TestWebDAVPostgres(t *testing.T) {
	f := setupScale(t)
	storage, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("LOCAL_STORAGE_ROOT", storage)
	root := filepath.Join(storage, "disk")
	write := func(name, body string) {
		t.Helper()
		full := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("secret.txt", "outside the bucket")
	write("docs/a & b.txt", "hello world")
	write("docs/sub/c.txt", "c")
	if err := os.Mkdir(filepath.Join(root, "docs/empty"), 0o755); err != nil {
		t.Fatal(err)
	}

	var provider uuid.UUID
	if err := f.db.QueryRow(`INSERT INTO providers(id,slug,name,protocol,auth_type) VALUES($1,$2,'Test','local','password') RETURNING id`, uuid.New(), uuid.NewString()).Scan(&provider); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { f.exec("DELETE FROM providers WHERE id=$1", provider) })
	if err := os.Mkdir(filepath.Join(storage, "other"), 0o755); err != nil {
		t.Fatal(err)
	}
	repos := &f.app.Repositories
	setup := func(ws uuid.UUID, bucket, disk string) (id, secret string, account uuid.UUID) {
		t.Helper()
		account = uuid.New()
		f.exec(`INSERT INTO storage_accounts(id,organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,status)
 VALUES($1,$2,$3,$4,$5,'disk',$6,'active')`, account, f.org, ws, provider, f.uid, account.String())
		t.Cleanup(func() { f.exec("DELETE FROM storage_accounts WHERE id=$1", account) })
		if err := repos.StorageAccount.UpdateCredentials(t.Context(), account, []byte(`{"subfolder":"`+disk+`"}`)); err != nil {
			t.Fatal(err)
		}
		if err := repos.S3Bucket.Create(t.Context(), models.S3Bucket{ID: uuid.New(), OrganizationID: f.org, WorkspaceID: ws, Name: bucket, RootPrefix: "docs/", CreatedBy: f.uid,
			StorageAccountID: uuid.NullUUID{UUID: account, Valid: true}}); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { f.exec("DELETE FROM s3_buckets WHERE name=$1", bucket) })
		id, secret = "CR"+strings.ToUpper(randomToken(12)), randomToken(32)
		if _, err := repos.S3Credential.Create(t.Context(), models.S3Credential{ID: uuid.New(), OrganizationID: f.org, WorkspaceID: ws, UserID: f.uid, AccessKeyID: id, Status: "active"}, []byte(secret)); err != nil {
			t.Fatal(err)
		}
		return
	}
	mine, foreign := "dav-"+uuid.NewString()[:8], "dav-"+uuid.NewString()[:8]
	id, secret, account := setup(f.ws, mine, "disk")
	otherID, otherSecret, _ := setup(f.other, foreign, "other")

	gateway := fiber.New(fiber.Config{StreamRequestBody: true, RequestMethods: s3gateway.Methods})
	blocked := false
	gateway.Use(func(c fiber.Ctx) error {
		err := c.Next()
		blocked = s3gateway.AuthFailed(c)
		return err
	})
	s3gateway.Register(gateway, &s3gateway.Service{Logger: f.app.Logger, Registry: f.app.Connectors, Pool: GatewayPool(f.app),
		Repos: s3gateway.RepoAdapter{S3Credentials: &repos.S3Credential, S3Buckets: &repos.S3Bucket, StorageAccount: &repos.StorageAccount}})

	type answer struct {
		body   string
		header func(string) string
	}
	user, password := id, secret
	do := func(method, path, body string, status int, headers ...string) answer {
		t.Helper()
		req := httptest.NewRequest(method, "/v1/webdav"+path, strings.NewReader(body))
		if user != "" {
			req.SetBasicAuth(user, password)
		}
		for i := 0; i < len(headers); i += 2 {
			req.Header.Set(headers[i], headers[i+1])
		}
		res, err := gateway.Test(req, fiber.TestConfig{Timeout: 20 * time.Second})
		if err != nil {
			t.Fatal(method, path, err)
		}
		defer res.Body.Close()
		raw, _ := io.ReadAll(res.Body)
		if res.StatusCode != status {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, res.StatusCode, status, raw)
		}
		return answer{string(raw), res.Header.Get}
	}
	list := func(path, depth string) (hrefs []string) {
		t.Helper()
		var out struct {
			XMLName  xml.Name `xml:"DAV: multistatus"`
			Response []struct {
				Href string `xml:"DAV: href"`
			} `xml:"DAV: response"`
		}
		if err := xml.Unmarshal([]byte(do("PROPFIND", path, "", 207, "Depth", depth).body), &out); err != nil {
			t.Fatal(err)
		}
		for _, r := range out.Response {
			hrefs = append(hrefs, strings.TrimPrefix(r.Href, "/v1/webdav/"))
		}
		slices.Sort(hrefs)
		return
	}
	same := func(got []string, want ...string) {
		t.Helper()
		slices.Sort(want)
		if !slices.Equal(got, want) {
			t.Fatalf("got %q want %q", got, want)
		}
	}
	b := "/" + mine

	// Sign-in.
	if a := do("OPTIONS", "/", "", 200); a.header("DAV") != "1" || !strings.Contains(a.header("Allow"), "PROPFIND") {
		t.Fatal("OPTIONS")
	}
	user = ""
	if a := do("PROPFIND", "/", "", 401); !strings.HasPrefix(a.header("WWW-Authenticate"), "Basic ") || blocked {
		t.Fatal("no challenge, or a first try counts as a failed sign-in")
	}
	for _, login := range [][2]string{{id, "wrong"}, {id, ""}, {"CRUNKNOWN0000000", secret}, {otherID, secret}} {
		user, password = login[0], login[1]
		if do("PROPFIND", "/", "", 401); !blocked {
			t.Fatal("a wrong password must count for the IP blocker")
		}
	}

	// Another workspace sees only its own bucket.
	user, password = otherID, otherSecret
	same(list("/", "1"), "", foreign+"/")
	for _, method := range []string{"PROPFIND", "GET", "HEAD", "PUT", "MKCOL", "DELETE"} {
		do(method, b+"/new", "", 404, "Depth", "1")
	}
	user, password = id, secret
	same(list("/", "1"), "", mine+"/")
	same(list("/", "0"), "")

	// Listing.
	same(list(b, "1"), mine+"/", mine+"/a%20&%20b.txt", mine+"/sub/", mine+"/empty/")
	same(list(b+"/sub", "1"), mine+"/sub/", mine+"/sub/c.txt")
	same(list(b+"/empty/", "1"), mine+"/empty/")
	same(list(b+"/a%20%26%20b.txt", "1"), mine+"/a%20&%20b.txt")
	do("PROPFIND", b+"/missing", "", 404, "Depth", "0")
	do("PROPFIND", b, "", 403, "Depth", "infinity")
	do("PROPFIND", b, "", 403)
	do("PROPFIND", b, "<not xml", 400, "Depth", "0")
	props := do("PROPFIND", b+"/sub/c.txt", `<?xml version="1.0"?><propfind xmlns="DAV:" xmlns:x="urn:x"><prop><getcontentlength/><resourcetype/><x:color/></prop></propfind>`, 207, "Depth", "0").body
	if !strings.Contains(props, "<D:getcontentlength>1</D:getcontentlength>") || !strings.Contains(props, `<color xmlns="urn:x"></color>`) || !strings.Contains(props, "404 Not Found") || strings.Contains(props, "displayname") {
		t.Fatal(props)
	}

	// Reading.
	if a := do("GET", b+"/a%20&%20b.txt", "", 200); a.body != "hello world" || !strings.Contains(a.header("Content-Security-Policy"), "sandbox") {
		t.Fatal(a.body)
	}
	if a := do("GET", b+"/a%20&%20b.txt", "", 206, "Range", "bytes=6-"); a.body != "world" {
		t.Fatal(a.body)
	}
	if a := do("HEAD", b+"/a%20&%20b.txt", "", 200); a.header("Content-Length") != "11" || a.body != "" {
		t.Fatal("HEAD")
	}
	do("GET", b+"/", "", 405)
	do("HEAD", b+"/", "", 200)

	// Nothing leaves the bucket's folder.
	for _, path := range []string{"/../secret.txt", "/%2e%2e/secret.txt", "/sub/%2E%2E/%2e%2e/secret.txt", "/..%2fsecret.txt", "/%2e%2e%5csecret.txt", "/a//b", "/%00"} {
		for _, method := range []string{"GET", "PROPFIND", "PUT", "MKCOL", "DELETE"} {
			req := httptest.NewRequest(method, "/", strings.NewReader("x"))
			req.URL.Opaque = "/v1/webdav" + b + path
			req.SetBasicAuth(id, secret)
			req.Header.Set("Depth", "1")
			res, err := gateway.Test(req)
			if err != nil {
				t.Fatal(err)
			}
			if raw, _ := io.ReadAll(res.Body); res.StatusCode < 400 || strings.Contains(string(raw), "outside the bucket") {
				t.Fatalf("%s %s: %d %s", method, path, res.StatusCode, raw)
			}
		}
	}
	if raw, err := os.ReadFile(filepath.Join(root, "secret.txt")); err != nil || string(raw) != "outside the bucket" {
		t.Fatal("changed a file outside the bucket", err)
	}

	// Writing.
	do("PUT", b+"/new/x.txt", "x", 409)
	do("MKCOL", b+"/new/deep", "", 409)
	do("MKCOL", b+"/new", "", 201)
	do("MKCOL", b+"/new", "", 405)
	do("MKCOL", b+"/withbody", "x", 415)
	do("PUT", b+"/new/x.txt", "one", 201)
	do("PUT", b+"/new/x.txt", "two", 204)
	do("PUT", b+"/new", "x", 405)
	if raw, err := os.ReadFile(filepath.Join(root, "docs/new/x.txt")); err != nil || string(raw) != "two" {
		t.Fatal(string(raw), err)
	}
	do("DELETE", b+"/new/", "", 403)
	do("DELETE", b+"/new/x.txt/", "", 404)
	do("DELETE", b+"/new/x.txt", "", 204)
	do("DELETE", b+"/new/x.txt", "", 404)
	for _, method := range []string{"PUT", "MKCOL", "DELETE"} {
		do(method, b, "", 405)
	}
	do("PATCH", b+"/sub/c.txt", "", 405)

	// Revoking the key or the account ends access at once.
	f.exec("UPDATE storage_accounts SET status='revoked' WHERE id=$1", account)
	do("PROPFIND", b, "", 403, "Depth", "1")
	f.exec("UPDATE s3_credentials SET status='revoked' WHERE access_key_id=$1", id)
	do("PROPFIND", "/", "", 401, "Depth", "1")
}
