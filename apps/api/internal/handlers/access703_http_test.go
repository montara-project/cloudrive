package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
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

type access703HTTP struct {
	details           string
	shared, denyShare bool
	writes            int
}

func (m *access703HTTP) RoundTrip(r *http.Request) (*http.Response, error) {
	reply := func(body string) (*http.Response, error) {
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	}
	if r.Method != "GET" {
		m.writes++
		if r.Method != "PATCH" || r.URL.Path != "/drive/v3/files/doc/permissions/p" {
			return nil, fmt.Errorf("unexpected mutation")
		}
		return reply("{}")
	}
	switch r.URL.Path {
	case "/drive/v3/files/root":
		return reply(`{"id":"actual"}`)
	case "/drive/v3/files/doc":
		scope := `"parents":["actual"]`
		if m.shared {
			scope = `"parents":["team"],"driveId":"team"`
		}
		return reply(fmt.Sprintf(`{"id":"doc","name":"Doc","mimeType":"text/plain","trashed":false,"ownedByMe":true,"capabilities":{"canShare":%t},%s}`, !m.denyShare, scope))
	case "/drive/v3/files/custom":
		return reply(`{"id":"custom","mimeType":"application/vnd.google-apps.folder","trashed":false,"capabilities":{"canListChildren":true}}`)
	case "/drive/v3/drives":
		return reply(`{"drives":[{"id":"team"}]}`)
	case "/drive/v3/about":
		return reply(`{"user":{"permissionId":"me"}}`)
	case "/drive/v3/files/doc/permissions":
		return reply(`{"permissions":[{"id":"p","emailAddress":"pat@example.test","type":"user","role":"reader"` + m.details + `}]}`)
	}
	return nil, fmt.Errorf("unexpected path %s", r.URL.Path)
}

func TestAccess703HTTP(t *testing.T) {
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
	exec("INSERT INTO organization_members VALUES(?,?,?,'admin',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", uuid.New(), org, uid)
	exec("INSERT INTO storage_accounts VALUES(?,?,'g','active',NULL,'fixture',NULL,'{}')", account, ws)
	application := &app.Application{DB: db}
	application.Repositories = repositories.New(application.Config.App, db, nil)
	application.Connectors = &connectors.Registry{GoogleClientID: "test", GoogleClientSecret: "test", Credentials: func(context.Context, uuid.UUID) ([]byte, error) {
		return []byte(`{"access_token":"test","refresh_token":"test"}`), nil
	}}
	h := s3GatewayHandler{app: application}
	mock := &access703HTTP{}
	api := fiber.New(fiber.Config{ErrorHandler: func(c fiber.Ctx, err error) error { status, _ := apperr.From(err); return c.SendStatus(status) }})
	api.Use(func(c fiber.Ctx) error {
		lib.ContextSetUID(c, uid)
		c.SetContext(context.WithValue(c.Context(), oauth2.HTTPClient, &http.Client{Transport: mock}))
		return c.Next()
	})
	api.Get("/:wsId/:accountId/access/item", h.Access703("item"))
	api.Post("/:wsId/:accountId/access/change", h.Access703("change"))
	call := func(action string, want int) bool {
		t.Helper()
		method, path, body := "GET", "item?id=doc", ""
		if action != "" {
			method, path = "POST", "change"
			parent := "actual"
			if mock.shared {
				parent = "team"
			}
			body = fmt.Sprintf(`{"id":"doc","action":%q,"parent":%q,"confirm":"Doc","permission":"p","email":"pat@example.test","previous":"reader","role":"writer"}`, action, parent)
		}
		before := mock.writes
		res, e := api.Test(httptest.NewRequest(method, "/"+ws.String()+"/"+account.String()+"/access/"+path, strings.NewReader(body)))
		if e != nil {
			t.Fatal(e)
		}
		defer res.Body.Close()
		if res.StatusCode != want {
			t.Fatalf("%s got %d want %d", path, res.StatusCode, want)
		}
		if action != "" && want == 200 {
			before++
		}
		if mock.writes != before {
			t.Fatal("unexpected Google write count")
		}
		if action != "" || want != 200 {
			return false
		}
		var out struct {
			Data struct{ Permissions []struct{ Direct bool } }
		}
		if err := json.NewDecoder(res.Body).Decode(&out); err != nil || len(out.Data.Permissions) != 1 {
			t.Fatalf("missing ACL %v", err)
		}
		return out.Data.Permissions[0].Direct
	}
	if !call("", 200) {
		t.Fatal("My Drive controls disabled")
	}
	call("update", 200)
	call("transfer", 403)
	mock.denyShare = true
	call("update", 403)
	mock.denyShare = false
	mock.details = `,"permissionDetails":[{"inherited":true}]`
	if call("", 200) {
		t.Fatal("inherited grant marked direct")
	}
	call("update", 403)
	mock.shared = true
	for _, details := range []string{"", `,"permissionDetails":[]`, `,"permissionDetails":[{}]`, `,"permissionDetails":[{"inherited":true}]`, `,"permissionDetails":[{"inherited":false},{"inherited":true}]`} {
		mock.details = details
		if call("", 200) {
			t.Fatal("ambiguous shared grant marked direct", details)
		}
		call("update", 403)
	}
	mock.details = `,"permissionDetails":[{"inherited":false}]`
	if !call("", 200) {
		t.Fatal("direct grant disabled")
	}
	call("update", 200)
	mock.shared = false
	mock.details = ""
	exec("UPDATE organization_members SET role='member'")
	call("", 403)
	call("update", 403)
	exec("UPDATE organization_members SET role='owner'")
	call("transfer", 200)
	exec(`UPDATE storage_accounts SET settings='{"root_folder_id":"custom"}'`)
	call("", 403)
	call("transfer", 403)
}
