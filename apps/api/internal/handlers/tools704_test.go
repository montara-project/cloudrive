package handlers

import (
	"context"
	"database/sql"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/repositories"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"golang.org/x/oauth2"
)

type transport704 struct{ googleDownloadTransport }

func (tr *transport704) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.Path == "/drive/v3/files/custom" {
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"id":"custom","mimeType":"application/vnd.google-apps.folder","trashed":false,"capabilities":{"canListChildren":true}}`))}, nil
	}
	return tr.googleDownloadTransport.RoundTrip(r)
}

func TestTools704Permissions(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := db.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	uid, org, ws, account := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	exec(`CREATE TABLE workspaces(id TEXT,organization_id TEXT,name TEXT,slug TEXT,description TEXT,created_by TEXT,deleted_at TIMESTAMP,created_at TIMESTAMP,updated_at TIMESTAMP);
 CREATE TABLE organization_members(id TEXT,organization_id TEXT,user_id TEXT,role TEXT,created_at TIMESTAMP,updated_at TIMESTAMP);
 CREATE TABLE providers(id TEXT,slug TEXT,protocol TEXT,is_active BOOLEAN,deleted_at TIMESTAMP);
 CREATE TABLE storage_accounts(id TEXT,workspace_id TEXT,provider_id TEXT,status TEXT,deleted_at TIMESTAMP,display_name TEXT,account_email TEXT,settings TEXT);
 INSERT INTO providers VALUES ('g','google_drive','oauth2_cloud',TRUE,NULL);`)
	exec("INSERT INTO workspaces VALUES(?,?,'test','test',NULL,?,NULL,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", ws, org, uid)
	exec("INSERT INTO organization_members VALUES(?,?,?,'member',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", uuid.New(), org, uid)
	exec(`INSERT INTO storage_accounts VALUES(?,?,'g','active',NULL,'test',NULL,'{"root_folder_id":"custom"}')`, account, ws)
	application := &app.Application{DB: db}
	application.Repositories = repositories.New(application.Config.App, db, nil)
	application.Connectors = &connectors.Registry{GoogleClientID: "test", GoogleClientSecret: "test", Credentials: func(context.Context, uuid.UUID) ([]byte, error) {
		return []byte(`{"access_token":"test","refresh_token":"test"}`), nil
	}}
	api := fiber.New(fiber.Config{ErrorHandler: func(c fiber.Ctx, err error) error { status, _ := apperr.From(err); return c.SendStatus(status) }})
	client := &http.Client{Transport: &transport704{}}
	api.Use(func(c fiber.Ctx) error {
		lib.ContextSetUID(c, uid)
		c.SetContext(context.WithValue(c.Context(), oauth2.HTTPClient, client))
		return c.Next()
	})
	h := s3GatewayHandler{app: application}
	api.Get("/:wsId/:accountId/item", h.Tools704("item"))
	api.Post("/:wsId/:accountId/restore", h.Tools704("restore"))
	check := func(op string, status int) {
		t.Helper()
		method := "GET"
		if op == "restore" {
			method = "POST"
		}
		req := httptest.NewRequest(method, "/"+ws.String()+"/"+account.String()+"/"+op, strings.NewReader(`{"id":"inside"}`))
		req.Header.Set("Content-Type", "application/json")
		res, err := api.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode != status {
			t.Fatalf("%s got %d want %d", op, res.StatusCode, status)
		}
	}
	check("item?id=inside", 200)
	check("item?id=external", 403)
	check("restore", 403)
	exec("UPDATE organization_members SET role='admin'")
	check("restore", 409)
	exec("UPDATE storage_accounts SET status='inactive'")
	check("item?id=inside", 404)
	exec("UPDATE storage_accounts SET status='active', workspace_id=?", uuid.New())
	check("item?id=inside", 404)
	exec("DELETE FROM organization_members")
	check("item?id=inside", 403)
}
