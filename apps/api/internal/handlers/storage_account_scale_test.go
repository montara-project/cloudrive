package handlers

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/config"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/lib/secretbox"
	"cloudrive/api/internal/middlewares"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"
	"cloudrive/api/internal/seeders"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type scaleFixture struct {
	ctx                 context.Context
	t                   *testing.T
	db                  *sql.DB
	api                 *fiber.App
	app                 *app.Application
	uid, org, ws, other uuid.UUID
}

func (f *scaleFixture) exec(query string, args ...any) {
	f.t.Helper()
	if _, err := f.db.Exec(query, args...); err != nil {
		f.t.Fatal(err)
	}
}

func setupScale(t *testing.T) *scaleFixture {
	t.Helper()
	dsn := os.Getenv("TEST_EDIT_DSN")
	if dsn == "" {
		t.Skip("requires isolated migrated TEST_EDIT_DSN")
	}
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	if err := (seeders.ProviderSeeder{DB: db}).Seed(); err != nil {
		t.Fatal(err)
	}
	key := make([]byte, 32)
	rand.Read(key)
	box, err := secretbox.NewSecretBox("v1:" + base64.StdEncoding.EncodeToString(key))
	if err != nil {
		t.Fatal(err)
	}
	a := &app.Application{Repositories: repositories.New(config.ConfigApp{}, db, box), Logger: slog.Default()}
	a.Config.Storage.AllowPrivateEndpoints = true // loopback fake S3 servers
	a.Connectors = &connectors.Registry{Version: a.AccountsVersion, AllowPrivateEndpoints: true, Credentials: a.Repositories.StorageAccount.Credentials}
	api := fiber.New(fiber.Config{ErrorHandler: middlewares.ErrorHandler(a.Logger)})
	f := &scaleFixture{t: t, app: a, db: db, api: api, uid: uuid.New(), org: uuid.New(), ws: uuid.New(), other: uuid.New()}
	f.exec("INSERT INTO users(id,email,first_name) VALUES($1,$2,'Test')", f.uid, f.uid.String()+"@example.invalid")
	t.Cleanup(func() { f.exec("DELETE FROM users WHERE id=$1", f.uid) })
	f.exec("INSERT INTO organizations(id,name,slug,created_by) VALUES($1,'test',$2,$3)", f.org, f.org.String(), f.uid)
	t.Cleanup(func() { f.exec("DELETE FROM organizations WHERE id=$1", f.org) })
	f.exec("INSERT INTO organization_members(organization_id,user_id,role) VALUES($1,$2,'member')", f.org, f.uid)
	f.exec("INSERT INTO workspaces(id,organization_id,name,slug,created_by) VALUES($1,$2,'test','test',$3),($4,$2,'other','other',$3)", f.ws, f.org, f.uid, f.other)
	api.Use(func(c fiber.Ctx) error {
		if f.ctx != nil {
			c.SetContext(f.ctx)
		}
		uid := f.uid
		if c.Get("X-Outsider") != "" {
			uid = uuid.New()
		}
		lib.ContextSetUID(c, uid)
		return c.Next()
	})
	h := storageAccountHandler{app: a}
	quota := storageAccountOAuthHandler{app: a}
	api.Get("/accounts", h.List)
	api.Get("/accounts/summary", h.Summary)
	api.Get("/accounts/:accountId", h.Get)
	api.Delete("/accounts/:accountId", h.Disconnect)
	api.Get("/accounts/:accountId/quota", quota.Quota)
	return f
}

func (f *scaleFixture) request(method, path string, status int, out any) {
	f.t.Helper()
	req := httptest.NewRequest(method, "/accounts"+path, nil)
	if strings.Contains(path, "outsider") {
		req.Header.Set("X-Outsider", "yes")
	}
	res, err := f.api.Test(req)
	if err != nil {
		f.t.Fatal(err)
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(res.Body)
	if err != nil || res.StatusCode != status {
		f.t.Fatalf("%s got %d want %d: %.500s %v", path, res.StatusCode, status, raw, err)
	}
	if out != nil {
		if err := json.Unmarshal(raw, out); err != nil {
			f.t.Fatal(err)
		}
	}
}

type accountPage struct {
	Data     []models.StorageAccount
	Metadata struct{ Total, Limit, Offset int }
}

func TestStorageScale(t *testing.T) {
	f := setupScale(t)
	var empty struct{ Data models.StorageSummary }
	f.request("GET", "/summary?workspace_id="+f.ws.String(), 200, &empty)
	if empty.Data.AccountsTotal != 0 || empty.Data.ByStatus == nil || empty.Data.ByProvider == nil || empty.Data.OldestCheckedAt != nil {
		t.Fatal("invalid empty summary", empty)
	}
	seed, err := os.ReadFile("../../scripts/seed_storage_scale.sql")
	if err != nil {
		t.Fatal(err)
	}
	for _, ws := range []uuid.UUID{f.ws, f.other} {
		f.exec(strings.ReplaceAll(string(seed), ":'ws'", "$1"), ws)
	}
	f.exec("UPDATE storage_accounts SET deleted_at=now() WHERE workspace_id=$1 AND external_account_id<>'scale-4'", f.other)
	base := "?workspace_id=" + f.ws.String()
	list := func(q string, total int) accountPage {
		t.Helper()
		var page accountPage
		f.request("GET", base+q, 200, &page)
		if page.Metadata.Total != total {
			t.Fatalf("%s got %d want %d", q, page.Metadata.Total, total)
		}
		return page
	}
	if page := list("&limit=500", 500); page.Metadata.Limit != 100 || len(page.Data) != 100 {
		t.Fatal("limit not clamped")
	}
	for offset := 0; offset < 500; offset += 25 {
		page := list(fmt.Sprintf("&limit=25&offset=%d", offset), 500)
		if len(page.Data) != 25 || page.Data[0].ExternalAccountID != fmt.Sprintf("scale-%d", offset+1) {
			t.Fatalf("default order at offset %d", offset)
		}
	}
	for _, field := range strings.Fields("id display_name status created_at updated_at account_email provider used_bytes total_bytes free_bytes checked_at") {
		for _, dir := range []string{"asc", "desc"} {
			col := "a." + field
			switch field {
			case "provider":
				col = "p.name"
			case "used_bytes", "total_bytes", "checked_at":
				col = "u." + field
			case "free_bytes":
				col = "u.total_bytes-u.used_bytes"
			}
			rows, err := f.db.Query("SELECT a.id FROM storage_accounts a JOIN providers p ON p.id=a.provider_id LEFT JOIN storage_account_usage u ON u.storage_account_id=a.id WHERE workspace_id=$1 ORDER BY "+col+" "+dir+" NULLS LAST,a.id", f.ws)
			if err != nil {
				t.Fatal(err)
			}
			seen := map[uuid.UUID]bool{}
			for offset := 0; offset < 500; offset += 100 {
				page := list(fmt.Sprintf("&limit=100&offset=%d&order_by=%s&order=%s", offset, field, dir), 500)
				for i, a := range page.Data {
					var id uuid.UUID
					if !rows.Next() || rows.Scan(&id) != nil || id != a.ID || seen[id] || a.WorkspaceID != f.ws {
						t.Fatalf("wrong order or duplicate %s %s at %d", field, dir, offset+i)
					}
					seen[id] = true
					if field == "used_bytes" && (a.Usage == nil) != (offset+i >= 400) {
						t.Fatal("snapshot null ordering")
					}
					if field == "free_bytes" && (a.Usage == nil || a.Usage.TotalBytes == nil) != (offset+i >= 300) {
						t.Fatal("capacity null ordering")
					}
				}
			}
			if len(seen) != 500 || rows.Err() != nil {
				t.Fatal(len(seen), rows.Err())
			}
			rows.Close()
		}
	}
	page := list("&q=sCaLe+437", 1)
	if len(page.Data) != 1 || page.Data[0].ExternalAccountID != "scale-437" {
		t.Fatal("missing 437")
	}
	id := page.Data[0].ID
	provider := "&provider_id=" + page.Data[0].ProviderID.String()
	for q, n := range map[string]int{
		"&q=Shared+alias": 45, "&q=user37%40": 5,
		"&q=Google+Drive": 125, "&q=google_drive": 125,
		"&q=%25": 1, "&q=%25_%5C": 1, "&q=%5C": 1,
		provider: 125, "&status=active": 460, provider + "&status=active&q=user37": 5,
	} {
		list(q, n)
	}
	if len(list(provider+"&offset=100&limit=100", 125).Data) != 25 {
		t.Fatal("filter after pagination")
	}
	for _, q := range []string{"status=bogus", "provider_id=oops", "order_by=invalid", "order=sideways", "q=" + strings.Repeat("x", 101)} {
		f.request("GET", base+"&"+q, 400, nil)
	}
	f.request("GET", base+"&outsider", 403, nil)
	f.request("GET", "/summary"+base+"&outsider", 403, nil)
	f.request("DELETE", "/"+id.String(), 403, nil)
	var response struct{ Data models.StorageSummary }
	f.request("GET", "/summary"+base, 200, &response)
	s := response.Data
	t.Logf("summary %+v", s)
	if s.AccountsTotal != 500 || s.ByStatus["active"] != 460 || len(s.ByStatus) != 5 || len(s.ByProvider) != 4 || s.UnknownAccounts != 100 || s.Quota.Accounts != 300 || s.UsedOnly.Accounts != 100 || s.UsedOnly.PartialAccounts != 50 || s.OldestCheckedAt == nil {
		t.Fatal(s)
	}
	for _, p := range s.ByProvider {
		if p.Count != 125 {
			t.Fatal(p)
		}
	}
	// Independent arithmetic on the fixture ordinals. Earlier ordinals
	// have newer checks, so keep the first member of each filesystem.
	var used, total, only int64
	err = f.db.QueryRow(`
 WITH sample AS (
 SELECT n,row_number() OVER(PARTITION BY CASE WHEN n%4=0 THEN (n-1)/8 ELSE -n END ORDER BY n) pos
 FROM generate_series(1,500) n WHERE n%5<>0)
 SELECT sum(n*1048576) FILTER(WHERE n%4<>2 AND pos=1),
 count(*) FILTER(WHERE n%4<>2 AND pos=1)*536870912,
 sum(n*1048576) FILTER(WHERE n%4=2) FROM sample`).Scan(&used, &total, &only)
	if err != nil || s.Quota.UsedBytes != used || s.Quota.TotalBytes != total || s.UsedOnly.UsedBytes != only {
		t.Fatal(err, used, total, only)
	}
	other := "?workspace_id=" + f.other.String()
	f.request("GET", other, 200, &page)
	if page.Metadata.Total != 1 || page.Data[0].WorkspaceID != f.other {
		t.Fatal("workspace leak")
	}
	f.request("GET", "/summary"+other, 200, &response)
	if response.Data.AccountsTotal != 1 || response.Data.Quota.UsedBytes != 4<<20 {
		t.Fatal(response)
	}
}
