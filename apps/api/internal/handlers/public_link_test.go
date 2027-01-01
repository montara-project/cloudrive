package handlers

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"database/sql/driver"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/middlewares"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"
	"github.com/gofiber/fiber/v3"
	"github.com/gofiber/fiber/v3/middleware/logger"
	"github.com/google/uuid"
	"modernc.org/sqlite"
)

func init() {
	// SQLite lacks this PostgreSQL function. Stored times compare as text.
	sqlite.MustRegisterScalarFunction("clock_timestamp", 0, func(*sqlite.FunctionContext, []driver.Value) (driver.Value, error) {
		return time.Now().UTC().Format(time.DateTime), nil
	})
}

type linkFile struct {
	currentID  string
	duringRead func()
}

func (f *linkFile) ResolveFile(context.Context, string) (string, error) { return f.currentID, nil }
func (f *linkFile) ReadFile(_ context.Context, id string, download bool) (io.ReadCloser, connectors.Object, error) {
	if f.duringRead != nil {
		f.duringRead()
	}
	obj := connectors.Object{Key: "report.html", Size: int64(len(id))}
	if !download {
		return nil, obj, nil
	}
	return io.NopCloser(strings.NewReader(id)), obj, nil
}

func TestPublicLinkLifecycle(t *testing.T) {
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
	exec(`CREATE TABLE organizations(id TEXT,deleted_at TIMESTAMP);
 CREATE TABLE organization_members(id TEXT,organization_id TEXT,user_id TEXT,role TEXT,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE workspaces(id TEXT,organization_id TEXT,name TEXT,slug TEXT,description TEXT,created_by TEXT,deleted_at TIMESTAMP,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE providers(id TEXT,slug TEXT,protocol TEXT,is_active BOOLEAN,deleted_at TIMESTAMP);
 CREATE TABLE storage_accounts(id TEXT,organization_id TEXT,workspace_id TEXT,provider_id TEXT,status TEXT,deleted_at TIMESTAMP,settings TEXT);
 CREATE TABLE public_links(id TEXT,workspace_id TEXT,account_id TEXT,file_id TEXT,file_name TEXT,token_hash BLOB,created_at TIMESTAMP,expires_at TIMESTAMP,revoked_at TIMESTAMP,password_hash TEXT,max_downloads INTEGER,download_count INTEGER DEFAULT 0);`)
	uid, org, ws, account := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	exec("INSERT INTO organizations VALUES(?,NULL)", org)
	exec("INSERT INTO organization_members(id,organization_id,user_id,role) VALUES(?,?,?,'owner')", uuid.New(), org, uid)
	exec("INSERT INTO workspaces(id,organization_id,name,slug,created_by) VALUES(?,?,'ws','ws',?)", ws, org, uid)
	exec("INSERT INTO providers VALUES('p','google_drive','oauth2_cloud',true,NULL)")
	exec("INSERT INTO storage_accounts VALUES(?,?,?,'p','active',NULL,'{}')", account, org, ws)
	a := &app.Application{DB: db}
	a.Repositories = repositories.New(a.Config.App, db, nil)
	h := NewPublicLinks(a)
	file := &linkFile{currentID: "original"}
	h.references = func(context.Context, models.StorageAccount) (connectors.FileReferences, error) { return file, nil }
	var logs bytes.Buffer
	api := fiber.New(fiber.Config{ErrorHandler: middlewares.ErrorHandler(slog.New(slog.NewTextHandler(&logs, nil)))})
	api.Use("/v1/public-links", MaskPublicLink)
	api.Use(logger.New(logger.Config{Stream: &logs}))
	api.Get("/v1/public-links/metadata", h.Public(false))
	api.Get("/v1/public-links/download", h.Public(true))
	api.Use(func(c fiber.Ctx) error { lib.ContextSetUID(c, uid); return c.Next() })
	api.Post("/:wsId/links", h.Create)
	api.Get("/:wsId/links", h.List)
	api.Delete("/:wsId/links/:linkId", h.Revoke)
	request := func(method, path, input string, want int) string {
		t.Helper()
		var secret string
		if strings.HasPrefix(path, "/v1/public-links/") {
			var action string
			secret, action, _ = strings.Cut(strings.TrimPrefix(path, "/v1/public-links/"), "/")
			if action == "" {
				action = "metadata"
			}
			path = "/v1/public-links/" + action
		}
		req := httptest.NewRequest(method, path, strings.NewReader(input))
		if secret != "" {
			req.Header.Set("Authorization", "Share "+secret)
		}
		req.Header.Set("Content-Type", "application/json")
		resp, err := api.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		b, err := io.ReadAll(resp.Body)
		if err != nil || resp.StatusCode != want {
			t.Fatalf("status %d want %d, error %v", resp.StatusCode, want, err)
		}
		if want == 200 && strings.HasSuffix(path, "/download") {
			if !strings.HasPrefix(resp.Header.Get("Content-Disposition"), "attachment") || resp.Header.Get("Content-Type") != "application/octet-stream" || resp.Header.Get("X-Content-Type-Options") != "nosniff" || !strings.Contains(resp.Header.Get("Cache-Control"), "no-store") {
				t.Fatal("unsafe download")
			}
		}
		return string(b)
	}
	manage := "/" + ws.String() + "/links"
	input := fmt.Sprintf(`{"account_id":"%s","key":"report.html"}`, account)
	request("POST", manage, input, 400)
	request("POST", manage, strings.TrimSuffix(input, "}")+`,"file_id":"changed"}`, 409)
	input = strings.TrimSuffix(input, "}") + `,"file_id":"original"}`
	request("POST", manage, strings.TrimSuffix(input, "}")+`,"days":0}`, 400)
	var created struct {
		Data struct {
			Token string
			Link  models.PublicLink
		}
	}
	if err := json.Unmarshal([]byte(request("POST", manage, input, 201)), &created); err != nil {
		t.Fatal(err)
	}
	token, l := created.Data.Token, created.Data.Link
	if len(token) != 64 || l.ExpiresAt.Sub(l.CreatedAt) != 7*24*time.Hour {
		t.Fatal("token or expiry")
	}
	var digest []byte
	sum := sha256.Sum256([]byte(token))
	if err = db.QueryRow("SELECT token_hash FROM public_links").Scan(&digest); err != nil || !bytes.Equal(sum[:], digest) {
		t.Fatal("digest")
	}
	public := "/v1/public-links/" + token
	revoke := manage + "/" + l.ID.String()
	t.Run("list omits secrets", func(t *testing.T) {
		list := request("GET", manage, "", 200)
		if !strings.Contains(list, l.ID.String()) || strings.Contains(list, token) || strings.Contains(list, "token") || strings.Contains(list, "original") {
			t.Fatal("invalid list")
		}
	})
	t.Run("member", func(t *testing.T) {
		exec("UPDATE organization_members SET role='member'")
		defer exec("UPDATE organization_members SET role='admin'")
		request("POST", manage, input, 403)
		request("DELETE", revoke, "", 403)
		request("GET", manage, "", 403)
	})
	t.Run("same name replacement", func(t *testing.T) {
		file.currentID = "replacement"
		if request("GET", public+"/download", "", 200) != "original" {
			t.Fatal("wrong file")
		}
		if !strings.Contains(request("GET", public, "", 200), "report.html") {
			t.Fatal("metadata")
		}
	})
	wrong := strings.Repeat("f", 64)
	missing := request("GET", "/v1/public-links/"+wrong, "", 404)
	if request("GET", "/v1/public-links/bad", "", 404) != missing {
		t.Fatal("malformed token error")
	}
	for name, updates := range map[string][2]string{
		"expired":           {"UPDATE public_links SET expires_at='2000-01-01'", "UPDATE public_links SET expires_at='2099-01-01'"},
		"disconnected":      {"UPDATE storage_accounts SET status='revoked'", "UPDATE storage_accounts SET status='active'"},
		"other workspace":   {"UPDATE storage_accounts SET workspace_id='other'", fmt.Sprintf("UPDATE storage_accounts SET workspace_id='%s'", ws)},
		"provider disabled": {"UPDATE providers SET is_active=false", "UPDATE providers SET is_active=true"},
		"workspace deleted": {"UPDATE workspaces SET deleted_at=CURRENT_TIMESTAMP", "UPDATE workspaces SET deleted_at=NULL"},
	} {
		t.Run(name, func(t *testing.T) {
			exec(updates[0])
			defer exec(updates[1])
			for _, suffix := range []string{"", "/download"} {
				if request("GET", public+suffix, "", 404) != missing {
					t.Fatal("different error")
				}
			}
		})
	}
	t.Run("root changed during download", func(t *testing.T) {
		file.duringRead = func() { exec(`UPDATE storage_accounts SET settings='{"root_folder_id":"changed"}'`) }
		defer func() { file.duringRead = nil; exec("UPDATE storage_accounts SET settings='{}'") }()
		request("GET", public+"/download", "", 404)
	})
	t.Run("revoked during download", func(t *testing.T) {
		file.duringRead = func() { exec("UPDATE public_links SET revoked_at=CURRENT_TIMESTAMP") }
		defer func() { file.duringRead = nil; exec("UPDATE public_links SET revoked_at=NULL") }()
		request("GET", public+"/download", "", 404)
	})
	t.Run("admin revokes", func(t *testing.T) {
		request("DELETE", revoke, "", 204)
		if request("GET", public, "", 404) != missing || request("GET", public+"/download", "", 404) != missing || strings.Contains(request("GET", manage, "", 200), l.ID.String()) {
			t.Fatal("revocation")
		}
	})
	t.Run("logs omit secrets", func(t *testing.T) {
		if !strings.Contains(logs.String(), "/v1/public-links/") || strings.Contains(logs.String(), token) || strings.Contains(logs.String(), wrong) {
			t.Fatal("access log invalid")
		}
	})
}
