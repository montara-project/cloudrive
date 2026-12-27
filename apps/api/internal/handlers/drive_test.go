package handlers

import (
	"context"
	"database/sql"
	"io"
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
)

type streamEditor struct{ t *testing.T }

func (e streamEditor) Drive(_ context.Context, op connectors.DriveOperation) (io.ReadCloser, connectors.Object, error) {
	if op.Key != "dir/file" {
		e.t.Fatal(op.Key)
	}
	if op.Action == "upload" {
		n, err := io.Copy(io.Discard, op.Body)
		if err != nil || n != op.Size || n != 3<<20 {
			e.t.Fatal(n, err)
		}
		return nil, connectors.Object{}, nil
	}
	return io.NopCloser(strings.NewReader("abc")), connectors.Object{Key: op.Key, Size: 3}, nil
}

func TestDriveStreaming(t *testing.T) {
	app := fiber.New(fiber.Config{BodyLimit: 2 << 20, StreamRequestBody: true})
	app.Put("/", func(c fiber.Ctx) error { return executeDrive(c, streamEditor{t}, "upload") })
	app.Get("/", func(c fiber.Ctx) error { return executeDrive(c, streamEditor{t}, "download") })
	for _, method := range []string{"GET", "PUT"} {
		data := ""
		if method == "PUT" {
			data = strings.Repeat("x", 3<<20)
		}
		req := httptest.NewRequest(method, "/?key=dir%2Ffile", strings.NewReader(data))
		res, err := app.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		if method == "PUT" && res.StatusCode != 204 || method == "GET" && (string(b) != "abc" || !strings.Contains(res.Header.Get("Content-Disposition"), "attachment")) {
			t.Fatal(res.StatusCode, string(b))
		}
	}
}

func TestDriveAuth(t *testing.T) {
	for _, action := range []string{"download", "upload", "folder", "rename", "move", "trash", "delete"} {
		app := fiber.New(fiber.Config{ErrorHandler: func(c fiber.Ctx, err error) error { status, _ := apperr.From(err); return c.SendStatus(status) }})
		app.Post("/", (&s3GatewayHandler{}).DriveAction(action))
		res, err := app.Test(httptest.NewRequest("POST", "/", nil))
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != 401 {
			t.Fatal(action, res.StatusCode)
		}
	}
}

func TestDrivePaths(t *testing.T) {
	for _, key := range []string{"", "/", "a//b", "../x", "a/..", "a/./b", "a\\b", "a\nb", "a/"} {
		if validDrivePath(key) {
			t.Error(key)
		}
	}
}

func TestDriveLimit(t *testing.T) {
	app := fiber.New()
	app.Put("/", func(c fiber.Ctx) error {
		c.Request().Header.SetContentLength(maxDriveUpload + 1)
		return executeDrive(c, nil, "upload")
	})
	res, err := app.Test(httptest.NewRequest("PUT", "/?key=a", nil))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != 413 {
		t.Fatal(res.StatusCode)
	}
}

func TestDriveMemberForbidden(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	uid, org, ws := uuid.New(), uuid.New(), uuid.New()
	_, err = db.Exec(`CREATE TABLE workspaces(id TEXT,organization_id TEXT,name TEXT,slug TEXT,description TEXT,created_by TEXT,deleted_at TIMESTAMP,created_at TIMESTAMP,updated_at TIMESTAMP);
 CREATE TABLE organization_members(id TEXT,organization_id TEXT,user_id TEXT,role TEXT,created_at TIMESTAMP,updated_at TIMESTAMP);`)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("INSERT INTO workspaces VALUES(?,?,'test','test',NULL,?,NULL,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", ws, org, uid); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("INSERT INTO organization_members VALUES(?,?,?,'member',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", uuid.New(), org, uid); err != nil {
		t.Fatal(err)
	}
	application := &app.Application{DB: db}
	application.Repositories = repositories.New(application.Config.App, db, nil)
	h := s3GatewayHandler{app: application}
	for _, action := range []string{"download", "upload", "folder", "rename", "move", "trash", "delete"} {
		t.Run(action, func(t *testing.T) {
			api := fiber.New(fiber.Config{ErrorHandler: func(c fiber.Ctx, err error) error { status, _ := apperr.From(err); return c.SendStatus(status) }})
			api.Use(func(c fiber.Ctx) error { lib.ContextSetUID(c, uid); return c.Next() })
			api.Post("/:wsId", h.DriveAction(action))
			res, err := api.Test(httptest.NewRequest("POST", "/"+ws.String(), nil))
			if err != nil {
				t.Fatal(err)
			}
			defer res.Body.Close()
			if res.StatusCode != 403 {
				t.Fatal(res.StatusCode)
			}
		})
	}
}
