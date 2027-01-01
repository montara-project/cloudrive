package handlers

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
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
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	_ "github.com/jackc/pgx/v5/stdlib"
)

// TEST_EDIT_DSN points to an isolated migrated PostgreSQL database.
func TestAccountEdit(t *testing.T) {
	dsn := os.Getenv("TEST_EDIT_DSN")
	if dsn == "" {
		t.Skip("set TEST_EDIT_DSN for storage HTTP integration")
	}
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	key := make([]byte, 32)
	rand.Read(key)
	box, err := secretbox.NewSecretBox("v1:" + base64.StdEncoding.EncodeToString(key))
	if err != nil {
		t.Fatal(err)
	}
	a := &app.Application{Repositories: repositories.New(config.ConfigApp{}, db, box)}
	repo := &a.Repositories.StorageAccount
	a.Connectors = &connectors.Registry{Version: a.AccountsVersion, Credentials: repo.Credentials}
	uid, org, ws, pid, id := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := db.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO users(id,email,first_name) VALUES ($1,$2,'Test')", uid, uid.String()+"@example.invalid")
	defer exec("DELETE FROM users WHERE id=$1", uid)
	exec("INSERT INTO organizations(id,name,slug,created_by) VALUES ($1,'test',$2,$3)", org, org.String(), uid)
	defer exec("DELETE FROM organizations WHERE id=$1", org)
	exec("INSERT INTO organization_members(organization_id,user_id,role) VALUES ($1,$2,'owner')", org, uid)
	exec("INSERT INTO workspaces(id,organization_id,name,slug,created_by) VALUES ($1,$2,'test','test',$3)", ws, org, uid)
	exec("INSERT INTO providers(id,slug,name,protocol,auth_type) VALUES ($1,$2,'Test','s3_compatible','access_key')", pid, pid.String())
	defer exec("DELETE FROM providers WHERE id=$1", pid)
	ctx := t.Context()
	if err := repo.Create(ctx, models.StorageAccount{ID: id, OrganizationID: org, WorkspaceID: ws, ProviderID: pid, OwnerUserID: uid, DisplayName: "test", ExternalAccountID: "test", Status: "active"}, []byte(`{"endpoint":"old.example.org","bucket":"old","access_key_id":"test","secret_access_key":"private-old"}`)); err != nil {
		t.Fatal(err)
	}
	defer exec("DELETE FROM storage_accounts WHERE id=$1", id)
	h := storageAccountHandler{app: a}
	api := fiber.New(fiber.Config{ErrorHandler: middlewares.ErrorHandler(slog.Default())})
	api.Use(func(c fiber.Ctx) error { lib.ContextSetUID(c, uid); return c.Next() })
	api.Post("/:accountId", h.Connect)
	api.Patch("/:accountId", h.Update)
	api.Put("/:accountId/credentials", h.Rotate)
	api.Get("/:accountId", h.Get)
	request := func(method, body string, status int) string {
		t.Helper()
		path := "/" + id.String()
		if method == "PUT" {
			path += "/credentials"
		}
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		res, err := api.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		data, _ := io.ReadAll(res.Body)
		if bytes.Contains(data, []byte("private-")) || bytes.Contains(data, []byte("secret_access_key")) {
			t.Fatal("leaked credentials")
		}
		if res.StatusCode != status {
			t.Fatalf("%s got %d want %d: %s", method, res.StatusCode, status, data)
		}
		return string(data)
	}
	cached := func() connectors.Connector {
		row, err := repo.Get(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		c, err := a.Connectors.For(ctx, connectors.AccountInput{ID: id, Settings: row.Settings}, "s3_compatible", "s3_compatible")
		if err != nil {
			t.Fatal(err)
		}
		return c
	}
	old := cached()
	for _, invalid := range []string{`[]`, `null`, `{"region":1}`, `{"secret_access_key":"private-key"}`} {
		request("PATCH", `{"settings":`+invalid+`}`, 400)
	}
	got := request("PATCH", `{"settings":{"bucket":"changed"},"status":"revoked"}`, 200)
	if !strings.Contains(got, "changed") || !strings.Contains(got, "revoked") || old == cached() {
		t.Fatal("settings/status not applied")
	}
	prev := cached()
	request("PUT", `{"settings":{"bucket":"rollback"},"credentials":{}}`, 400)
	if strings.Contains(request("GET", "", 200), "rollback") {
		t.Fatal("partial update")
	}
	rotate := `{"credentials":{"endpoint":"new.example.org","access_key_id":"new","secret_access_key":"private-new"},"settings":{"bucket":"rotated"},"status":"active"}`
	request("PUT", rotate, 200)
	raw, err := repo.Credentials(ctx, id)
	if err != nil || !bytes.Contains(raw, []byte("private-new")) || prev == cached() || !strings.Contains(request("GET", "", 200), "rotated") {
		t.Fatal("rotation not applied")
	}
	rows := []models.StorageAccount{{ID: id, Settings: []byte(`{"bucket":"rotated"}`)}}
	if err := repo.DescribeSources(ctx, rows); err != nil || rows[0].Source == nil || rows[0].Source.Bucket != "rotated" {
		t.Fatalf("summary: %v", err)
	}
	smb := models.StorageAccount{ID: uuid.New(), OrganizationID: org, WorkspaceID: ws, ProviderID: uuid.New(), OwnerUserID: uid, DisplayName: "nas", ExternalAccountID: "nas", Status: "active"}
	exec("INSERT INTO providers(id,slug,name,protocol,auth_type) VALUES ($1,$2,'Test','smb','password')", smb.ProviderID, smb.ProviderID.String())
	defer exec("DELETE FROM providers WHERE id=$1", smb.ProviderID)
	if err := repo.Create(ctx, smb, []byte(`{"host":"nas.example.org","share":"Team","username":"private-user","password":"private-pass"}`)); err != nil {
		t.Fatal(err)
	}
	defer exec("DELETE FROM storage_accounts WHERE id=$1", smb.ID)
	mixed := []models.StorageAccount{{ID: id}, {ID: smb.ID}}
	if err := repo.DescribeSources(ctx, mixed); err != nil || mixed[0].FolderSource != nil || mixed[1].Source != nil || mixed[1].FolderSource == nil || mixed[1].FolderSource.Host != "nas.example.org" {
		t.Fatalf("smb source: %v %+v", err, mixed)
	}
	create := `{"workspace_id":"` + ws.String() + `","provider_id":"` + pid.String() + `","display_name":"Another","external_account_id":"another","credentials":{"endpoint":"NEW.example.org","bucket":"rotated","access_key_id":"a","secret_access_key":"private-new"}}`
	if !strings.Contains(request("POST", create, 409), "test") {
		t.Fatal("no duplicate warning on create")
	}
	another := models.StorageAccount{ID: uuid.New(), OrganizationID: org, WorkspaceID: ws, ProviderID: pid, OwnerUserID: uid, DisplayName: "Duplicate test", ExternalAccountID: "second", Status: "active", Settings: []byte(`{"bucket":"rotated"}`)}
	if name, err := repo.DuplicateSource(ctx, another, "s3_compatible", raw); err != nil || name != "test" {
		t.Fatal(name, err)
	}
	another.OrganizationID = uuid.New()
	if name, err := repo.DuplicateSource(ctx, another, "s3_compatible", raw); err != nil || name != "" {
		t.Fatal("cross-tenant duplicate")
	}
	another.OrganizationID = org
	another.Settings = []byte(`{"bucket":"rotated","root_prefix":"other/"}`)
	if name, err := repo.DuplicateSource(ctx, another, "s3_compatible", raw); err != nil || name != "" {
		t.Fatal("prefix mismatch")
	}
	another.Settings = []byte(`{"bucket":"rotated"}`)
	if err := repo.Create(ctx, another, raw); err != nil {
		t.Fatal(err)
	}
	defer exec("DELETE FROM storage_accounts WHERE id=$1", another.ID)
	if !strings.Contains(request("PATCH", `{"settings":{"bucket":"rotated"}}`, 409), "Duplicate test") {
		t.Fatal("no warning")
	}
	request("PATCH", `{"settings":{"bucket":"rotated"},"confirm_duplicate":true}`, 200)
	another.ExternalAccountID = "test"
	if name, err := repo.DuplicateSource(ctx, another, "oauth2_cloud", nil); err != nil || name != "test" {
		t.Fatal(name, err)
	}
	exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", org)
	request("PATCH", `{"settings":{}}`, 403)
	request("PUT", rotate, 403)
}

func TestOAuthConfirmation(t *testing.T) {
	key := make([]byte, 32)
	rand.Read(key)
	box, err := secretbox.NewSecretBox("v1:" + base64.StdEncoding.EncodeToString(key))
	if err != nil {
		t.Fatal(err)
	}
	h := storageAccountOAuthHandler{app: &app.Application{Repositories: repositories.New(config.ConfigApp{}, nil, box)}}
	api := fiber.New(fiber.Config{ErrorHandler: middlewares.ErrorHandler(slog.Default())})
	api.Get("/", func(c fiber.Ctx) error {
		return h.prompt(c, "<b>Test</b> — user@example.com", pendingOAuth{provider: models.Provider{Slug: "google_drive"}}, connectors.Credentials{"access_token": "private-token"})
	})
	api.Post("/:provider_slug", h.Confirm)
	res, err := api.Test(httptest.NewRequest("GET", "/", nil))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(res.Body)
	if res.StatusCode != 200 || bytes.Contains(data, []byte("private-token")) || !bytes.Contains(data, []byte("<!--email_off-->&lt;b&gt;Test&lt;/b&gt; — user@example.com<!--/email_off-->")) {
		t.Fatal("unsafe confirmation")
	}
	// The browser drops the page's styles unless the served bytes match the CSP hash.
	_, css, _ := strings.Cut(string(data), "<style>")
	css, _, _ = strings.Cut(css, "</style>")
	sum := sha256.Sum256([]byte(css))
	if csp := res.Header.Get("Content-Security-Policy"); !strings.Contains(csp, "default-src 'none'; style-src 'sha256-"+base64.StdEncoding.EncodeToString(sum[:])+"';") {
		t.Fatal("stylesheet does not match CSP", csp)
	}
	h.pending.Lock()
	var ticket string
	for k := range h.pending.entries {
		ticket = k
	}
	h.pending.Unlock()
	if ticket == "" {
		t.Fatal("no ticket")
	}
	for _, slug := range []string{"dropbox", "google_drive"} {
		req := httptest.NewRequest("POST", "/"+slug, strings.NewReader("ticket="+ticket))
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		resp, err := api.Test(req)
		if err != nil || resp.StatusCode != 400 {
			t.Fatal("wrong provider or replay accepted")
		}
		resp.Body.Close()
	}
}
