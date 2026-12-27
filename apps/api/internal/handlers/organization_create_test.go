package handlers

import (
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func TestCreateTwoOrganizations(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`CREATE TABLE organizations(id TEXT PRIMARY KEY,name TEXT,slug TEXT UNIQUE,logo TEXT,created_by TEXT,deleted_at TIMESTAMP,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE organization_members(organization_id TEXT,user_id TEXT,role TEXT);`)
	if err != nil {
		t.Fatal(err)
	}
	application := &app.Application{DB: db}
	application.Repositories = repositories.New(application.Config.App, db, nil)
	owner := uuid.New()
	api := fiber.New()
	api.Post("/", func(c fiber.Ctx) error { lib.ContextSetUID(c, owner); return c.Next() }, (&organizationHandler{app: application}).Create)
	for _, slug := range []string{"first", "second"} {
		req := httptest.NewRequest("POST", "/", strings.NewReader(`{"name":"Example","slug":"`+slug+`"}`))
		req.Header.Set("Content-Type", "application/json")
		res, err := api.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode != 201 {
			t.Fatalf("%s: HTTP %d", slug, res.StatusCode)
		}
		var response struct{ Data models.Organization }
		if err = json.NewDecoder(res.Body).Decode(&response); err != nil {
			t.Fatal(err)
		}
		id := response.Data.ID
		if id == uuid.Nil || id.Version() != 7 {
			t.Errorf("%s: invalid organization ID %s", slug, id)
		}
		var role string
		if err = db.QueryRow("SELECT role FROM organization_members WHERE organization_id=? AND user_id=?", id, owner).Scan(&role); err != nil || role != "owner" {
			t.Fatal(role, err)
		}
	}
}
