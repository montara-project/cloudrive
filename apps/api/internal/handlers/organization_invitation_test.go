package handlers

import (
	"crypto/sha256"
	"database/sql"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	_ "modernc.org/sqlite"
)

func TestInvitation(t *testing.T) {
	for _, tc := range []struct {
		name, email, status, expiry string
		want                        int
	}{
		{"valid", "Member@example.org", "pending", "2099-01-01", 200},
		{"unverified", "member@example.org", "pending", "2099-01-01", 403},
		{"expired", "member@example.org", "pending", "2000-01-01", 403},
		{"used", "member@example.org", "accepted", "2099-01-01", 403},
		{"wrong email", "other@example.org", "pending", "2099-01-01", 403},
		{"revoked", "member@example.org", "revoked", "2099-01-01", 403},
		{"non-admin", "member@example.org", "pending", "2099-01-01", 403},
		{"already-member", "member@example.org", "pending", "2099-01-01", 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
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
			exec(`ATTACH DATABASE ':memory:' AS authula;
 CREATE TABLE authula.users(id TEXT,email TEXT,email_verified BOOLEAN);
 CREATE TABLE organizations(id TEXT, deleted_at TIMESTAMP);
 CREATE TABLE organization_invitations(id TEXT,invited_by TEXT,organization_id TEXT,email TEXT,role TEXT,token TEXT,status TEXT,expires_at TIMESTAMP,updated_at TIMESTAMP,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,workspace_id TEXT,workspace_role TEXT);
 CREATE TABLE organization_members(id TEXT,organization_id TEXT,user_id TEXT,role TEXT,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE(organization_id,user_id));`)
			uid, org := uuid.New(), uuid.New()
			token := strings.Repeat("a", 64)
			exec("INSERT INTO authula.users VALUES(?,?,?)", uid, tc.email, tc.name != "unverified")
			exec("INSERT INTO organizations VALUES(?,NULL)", org)
			application := &app.Application{DB: db}
			application.Repositories = repositories.New(application.Config.App, db, nil)
			h := organizationInvitationHandler{app: application}
			expiry, err := time.Parse("2006-01-02", tc.expiry)
			if err != nil {
				t.Fatal(err)
			}
			if err = h.repo().Create(t.Context(), models.OrganizationInvitation{ID: uuid.New(), OrganizationID: org, Email: "member@example.org", Role: "admin", Token: token, Status: tc.status, ExpiresAt: expiry, InvitedBy: uid}); err != nil {
				t.Fatal(err)
			}
			var stored string
			if err = db.QueryRow("SELECT token FROM organization_invitations").Scan(&stored); err != nil || stored != fmt.Sprintf("%x", sha256.Sum256([]byte(token))) {
				t.Fatal("expected SHA-256 digest", err)
			}
			api := fiber.New(fiber.Config{ErrorHandler: func(c fiber.Ctx, err error) error {
				code, _ := apperr.From(err)
				return c.Status(code).SendString(err.Error())
			}})
			api.Use(func(c fiber.Ctx) error { lib.ContextSetUID(c, uid); return c.Next() })
			api.Post("/accept", h.Accept)
			api.Post("/:orgId/create", h.Create)
			path := "/accept"
			if tc.name == "non-admin" || tc.name == "already-member" {
				exec("INSERT INTO organization_members(id,organization_id,user_id,role) VALUES(?,?,?,'member')", uuid.New(), org, uid)
				if tc.name == "non-admin" {
					path = "/" + org.String() + "/create"
				}
			}
			post := func(want int) {
				t.Helper()
				req := httptest.NewRequest("POST", path, strings.NewReader(`{"token":"`+token+`"}`))
				req.Header.Set("Content-Type", "application/json")
				res, err := api.Test(req)
				if err != nil {
					t.Fatal(err)
				}
				defer res.Body.Close()
				if res.StatusCode != want {
					t.Fatalf("got %d, want %d", res.StatusCode, want)
				}
			}
			post(tc.want)
			expected := tc.status
			if tc.want == 200 {
				expected = "accepted"
				wantRole := "admin"
				if tc.name == "already-member" {
					wantRole = "member"
				}
				m, err := application.Repositories.OrganizationMember.Get(t.Context(), org, uid)
				if err != nil || m.Role != wantRole {
					t.Fatalf("membership: %+v, %v", m, err)
				}
				post(403)
			}
			var status string
			if err := db.QueryRow("SELECT status FROM organization_invitations").Scan(&status); err != nil || status != expected {
				t.Fatalf("status %s, want %s: %v", status, expected, err)
			}
			var n int
			wantAdmin := tc.want == 200 && tc.name != "already-member"
			if err := db.QueryRow("SELECT COUNT(*) FROM organization_members WHERE role='admin'").Scan(&n); err != nil || (n == 1) != wantAdmin {
				t.Fatalf("admin count %d: %v", n, err)
			}
		})
	}
}
