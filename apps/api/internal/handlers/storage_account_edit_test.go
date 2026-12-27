package handlers

import (
	"bytes"
	"crypto/rand"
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
	exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", org)
	request("PATCH", `{"settings":{}}`, 403)
	request("PUT", rotate, 403)
}
