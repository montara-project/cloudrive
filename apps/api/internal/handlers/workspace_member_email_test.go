package handlers

import (
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/middlewares"
	"cloudrive/api/internal/repositories"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	_ "modernc.org/sqlite"
)

type emailFixture struct {
	db             *sql.DB
	api            *fiber.App
	caller         *uuid.UUID
	org, otherOrg  uuid.UUID
	ws, otherWS    uuid.UUID
	owner, wsAdmin uuid.UUID
	plain, target  uuid.UUID
	regOutsider    uuid.UUID
	wsName         string
}

func newEmailFixture(t *testing.T) *emailFixture {
	t.Helper()
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	db.SetMaxOpenConns(1)
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := db.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`ATTACH DATABASE ':memory:' AS authula;
 CREATE TABLE authula.users(id TEXT,email TEXT,email_verified BOOLEAN);
 CREATE TABLE users(id TEXT,email TEXT);
 CREATE TABLE organizations(id TEXT,deleted_at TIMESTAMP);
 CREATE TABLE organization_members(id TEXT,organization_id TEXT,user_id TEXT,role TEXT,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,UNIQUE(organization_id,user_id));
 CREATE TABLE workspaces(id TEXT,organization_id TEXT,name TEXT,slug TEXT,description TEXT,created_by TEXT,deleted_at TIMESTAMP,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE workspace_members(id TEXT,workspace_id TEXT,organization_id TEXT,user_id TEXT,role TEXT,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,UNIQUE(workspace_id,user_id));
 CREATE TABLE organization_invitations(id TEXT,invited_by TEXT,organization_id TEXT,email TEXT,role TEXT,token TEXT,status TEXT,expires_at TIMESTAMP,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,workspace_id TEXT,workspace_role TEXT);
 CREATE UNIQUE INDEX uq_pending ON organization_invitations(organization_id,email) WHERE status='pending';`)

	f := &emailFixture{db: db, org: uuid.New(), otherOrg: uuid.New(), ws: uuid.New(), otherWS: uuid.New(),
		owner: uuid.New(), wsAdmin: uuid.New(), plain: uuid.New(), target: uuid.New(), regOutsider: uuid.New(), wsName: "Alpha"}
	caller := f.owner
	f.caller = &caller

	user := func(id uuid.UUID, email string) {
		exec("INSERT INTO users VALUES(?,?)", id, email)
		exec("INSERT INTO authula.users VALUES(?,?,1)", id, email)
	}
	member := func(org, uid uuid.UUID, role string) {
		exec("INSERT INTO organization_members(id,organization_id,user_id,role) VALUES(?,?,?,?)", uuid.New(), org, uid, role)
	}
	wsMember := func(ws, org, uid uuid.UUID, role string) {
		exec("INSERT INTO workspace_members(id,workspace_id,organization_id,user_id,role) VALUES(?,?,?,?,?)", uuid.New(), ws, org, uid, role)
	}

	user(f.owner, "owner@example.org")
	user(f.wsAdmin, "wsadmin@example.org")
	user(f.plain, "plain@example.org")
	user(f.target, "target@example.org")
	user(f.regOutsider, "registered@example.org")

	for _, org := range []uuid.UUID{f.org, f.otherOrg} {
		exec("INSERT INTO organizations VALUES(?,NULL)", org)
	}
	member(f.org, f.owner, "owner")
	member(f.org, f.wsAdmin, "member")
	member(f.org, f.plain, "member")
	member(f.org, f.target, "member")
	exec("INSERT INTO workspaces(id,organization_id,name,slug,created_by) VALUES(?,?,?,?,?)", f.ws, f.org, f.wsName, "alpha", f.owner)
	exec("INSERT INTO workspaces(id,organization_id,name,slug,created_by) VALUES(?,?,?,?,?)", f.otherWS, f.otherOrg, "Beta", "beta", f.owner)
	wsMember(f.ws, f.org, f.owner, "admin")
	wsMember(f.ws, f.org, f.wsAdmin, "admin")

	application := &app.Application{DB: db}
	application.Repositories = repositories.New(application.Config.App, db, nil)
	members := workspaceMemberHandler{app: application}
	invitations := organizationInvitationHandler{app: application}
	f.api = fiber.New(fiber.Config{ErrorHandler: middlewares.ErrorHandler(slog.Default())})
	f.api.Use(func(c fiber.Ctx) error { lib.ContextSetUID(c, *f.caller); return c.Next() })
	f.api.Post("/workspaces/:wsId/members", members.Add)
	f.api.Post("/accept", invitations.Accept)
	return f
}

func (f *emailFixture) post(t *testing.T, path, body string) (int, map[string]any, http.Header) {
	t.Helper()
	req := httptest.NewRequest("POST", path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	res, err := f.api.Test(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	var decoded map[string]any
	_ = json.Unmarshal(raw, &decoded)
	if decoded == nil {
		decoded = map[string]any{"raw": string(raw)}
	}
	return res.StatusCode, decoded, res.Header
}

func (f *emailFixture) addBody(email, role string) string {
	body, _ := json.Marshal(map[string]string{"email": email, "role": role})
	return string(body)
}

func (f *emailFixture) addPath() string { return "/workspaces/" + f.ws.String() + "/members" }

func dataOf(t *testing.T, body map[string]any) map[string]any {
	t.Helper()
	data, ok := body["data"].(map[string]any)
	if !ok {
		t.Fatalf("no data object in %v", body)
	}
	return data
}

func TestAddMemberByEmailExistingMember(t *testing.T) {
	f := newEmailFixture(t)
	*f.caller = f.wsAdmin
	status, body, _ := f.post(t, f.addPath(), f.addBody("  Target@Example.org ", "viewer"))
	if status != 201 {
		t.Fatalf("status %d: %v", status, body)
	}
	data := dataOf(t, body)
	if data["user_id"] != f.target.String() || data["role"] != "viewer" {
		t.Fatalf("unexpected member %v", data)
	}
}

func TestAddMemberByEmailOutsiderIndistinguishable(t *testing.T) {
	f := newEmailFixture(t)
	var bodies []map[string]any
	for _, email := range []string{"registered@example.org", "ghost@example.org"} {
		status, body, header := f.post(t, f.addPath(), f.addBody(email, "admin"))
		if status != 201 {
			t.Fatalf("%s: status %d: %v", email, status, body)
		}
		if header.Get("Cache-Control") != "no-store" {
			t.Fatalf("%s: Cache-Control = %q, want no-store", email, header.Get("Cache-Control"))
		}
		data := dataOf(t, body)
		if len(data["token"].(string)) != 64 || data["role"] != "member" ||
			data["workspace_role"] != "admin" || data["workspace_id"] != f.ws.String() ||
			data["email"] != email || data["email_sent"] != false {
			t.Fatalf("%s: unexpected invitation %v", email, data)
		}
		bodies = append(bodies, body)
	}
	if bodies[0]["message"] != bodies[1]["message"] {
		t.Fatalf("messages differ: %v vs %v", bodies[0]["message"], bodies[1]["message"])
	}
	if len(dataOf(t, bodies[0])) != len(dataOf(t, bodies[1])) {
		t.Fatalf("response shapes differ: %v vs %v", bodies[0], bodies[1])
	}
}

func TestAddMemberByEmailRightsAndStates(t *testing.T) {
	f := newEmailFixture(t)

	*f.caller = f.wsAdmin
	status, body, _ := f.post(t, f.addPath(), f.addBody("outsider@example.org", "member"))
	if status != 403 || !strings.Contains(body["message"].(string), "organization owner or admin") {
		t.Fatalf("workspace admin outsider invite: %d %v", status, body)
	}

	*f.caller = f.plain
	status, _, _ = f.post(t, f.addPath(), f.addBody("target@example.org", "member"))
	if status != 403 {
		t.Fatalf("plain member add: status %d, want 403", status)
	}

	*f.caller = f.owner
	status, _, _ = f.post(t, f.addPath(), f.addBody("outsider@example.org", "member"))
	if status != 201 {
		t.Fatalf("owner outsider invite: status %d", status)
	}
	status, body, _ = f.post(t, f.addPath(), f.addBody("Outsider@Example.org", "viewer"))
	if status != 409 || !strings.Contains(body["message"].(string), "Invitations tab") {
		t.Fatalf("pending duplicate: %d %v", status, body)
	}

	status, body, _ = f.post(t, f.addPath(), f.addBody("owner@example.org", "member"))
	if status != 409 || !strings.Contains(body["message"].(string), "You are already a member") {
		t.Fatalf("self invite: %d %v", status, body)
	}

	status, body, _ = f.post(t, f.addPath(), f.addBody("wsadmin@example.org", "member"))
	if status != 409 || !strings.Contains(body["message"].(string), "already a member") {
		t.Fatalf("already member: %d %v", status, body)
	}
}

func TestAddMemberByEmailExpiredPendingReplaced(t *testing.T) {
	f := newEmailFixture(t)
	if _, err := f.db.Exec(`INSERT INTO organization_invitations(id,invited_by,organization_id,email,role,token,status,expires_at,workspace_id,workspace_role)
		VALUES(?,?,?,?,?,?,?,?,?,?)`, uuid.New(), f.owner, f.org, "stale@example.org", "member", "x", "pending", "2000-01-01 00:00:00", f.ws, "member"); err != nil {
		t.Fatal(err)
	}
	*f.caller = f.owner
	status, body, _ := f.post(t, f.addPath(), f.addBody("stale@example.org", "viewer"))
	if status != 201 {
		t.Fatalf("status %d: %v", status, body)
	}
	if dataOf(t, body)["workspace_role"] != "viewer" {
		t.Fatalf("unexpected invitation %v", body)
	}
}

func TestAddMemberLegacyUserID(t *testing.T) {
	f := newEmailFixture(t)
	*f.caller = f.wsAdmin
	raw, _ := json.Marshal(map[string]string{"user_id": f.target.String(), "role": "member"})
	status, body, _ := f.post(t, f.addPath(), string(raw))
	if status != 201 || dataOf(t, body)["user_id"] != f.target.String() {
		t.Fatalf("status %d: %v", status, body)
	}
}

func (f *emailFixture) inviteAndAccept(t *testing.T, email, role string) (map[string]any, uuid.UUID) {
	t.Helper()
	*f.caller = f.owner
	status, body, _ := f.post(t, f.addPath(), f.addBody(email, role))
	if status != 201 {
		t.Fatalf("invite: status %d: %v", status, body)
	}
	token := dataOf(t, body)["token"].(string)
	uid := uuid.New()
	if _, err := f.db.Exec("INSERT INTO authula.users VALUES(?,?,1)", uid, email); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Exec("INSERT INTO users VALUES(?,?)", uid, email); err != nil {
		t.Fatal(err)
	}
	*f.caller = uid
	raw, _ := json.Marshal(map[string]string{"token": token})
	status, body, _ = f.post(t, "/accept", string(raw))
	if status != 200 {
		t.Fatalf("accept: status %d: %v", status, body)
	}
	return body, uid
}

func (f *emailFixture) acceptJSON(t *testing.T, body map[string]any) map[string]any {
	t.Helper()
	return dataOf(t, body)
}

func TestInvitationAcceptAddsBothMemberships(t *testing.T) {
	f := newEmailFixture(t)
	body, uid := f.inviteAndAccept(t, "newhire@example.org", "viewer")
	data := f.acceptJSON(t, body)
	if data["workspace_role"] != "viewer" || data["workspace_name"] != f.wsName || data["organization_id"] != f.org.String() {
		t.Fatalf("unexpected accept payload %v", data)
	}
	var orgRole, wsRole string
	if err := f.db.QueryRow("SELECT role FROM organization_members WHERE organization_id=? AND user_id=?", f.org, uid).Scan(&orgRole); err != nil || orgRole != "member" {
		t.Fatalf("org membership: %q %v", orgRole, err)
	}
	if err := f.db.QueryRow("SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=?", f.ws, uid).Scan(&wsRole); err != nil || wsRole != "viewer" {
		t.Fatalf("ws membership: %q %v", wsRole, err)
	}
}

func TestInvitationAcceptWhenAlreadyInOrganization(t *testing.T) {
	f := newEmailFixture(t)
	*f.caller = f.owner
	status, body, _ := f.post(t, f.addPath(), f.addBody("joiner@example.org", "admin"))
	if status != 201 {
		t.Fatalf("invite: status %d: %v", status, body)
	}
	token := dataOf(t, body)["token"].(string)
	uid := uuid.New()
	if _, err := f.db.Exec("INSERT INTO authula.users VALUES(?,?,1)", uid, "joiner@example.org"); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Exec("INSERT INTO users VALUES(?,?)", uid, "joiner@example.org"); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Exec("INSERT INTO organization_members(id,organization_id,user_id,role) VALUES(?,?,?,'member')", uuid.New(), f.org, uid); err != nil {
		t.Fatal(err)
	}
	*f.caller = uid
	raw, _ := json.Marshal(map[string]string{"token": token})
	status, body, _ = f.post(t, "/accept", string(raw))
	if status != 200 {
		t.Fatalf("accept: status %d: %v", status, body)
	}
	var orgRole, wsRole string
	if err := f.db.QueryRow("SELECT role FROM organization_members WHERE organization_id=? AND user_id=?", f.org, uid).Scan(&orgRole); err != nil || orgRole != "member" {
		t.Fatalf("org role lowered/changed: %q %v", orgRole, err)
	}
	if err := f.db.QueryRow("SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=?", f.ws, uid).Scan(&wsRole); err != nil || wsRole != "admin" {
		t.Fatalf("ws membership: %q %v", wsRole, err)
	}
}

func TestInvitationAcceptDeletedOrWrongOrgWorkspace(t *testing.T) {
	f := newEmailFixture(t)
	*f.caller = f.owner
	status, body, _ := f.post(t, f.addPath(), f.addBody("late@example.org", "member"))
	if status != 201 {
		t.Fatalf("invite: status %d: %v", status, body)
	}
	token := dataOf(t, body)["token"].(string)
	if _, err := f.db.Exec("UPDATE workspaces SET deleted_at=CURRENT_TIMESTAMP WHERE id=?", f.ws); err != nil {
		t.Fatal(err)
	}
	uid := uuid.New()
	if _, err := f.db.Exec("INSERT INTO authula.users VALUES(?,?,1)", uid, "late@example.org"); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Exec("INSERT INTO users VALUES(?,?)", uid, "late@example.org"); err != nil {
		t.Fatal(err)
	}
	*f.caller = uid
	raw, _ := json.Marshal(map[string]string{"token": token})
	status, body, _ = f.post(t, "/accept", string(raw))
	if status != 200 {
		t.Fatalf("accept: status %d: %v", status, body)
	}
	var n int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM workspace_members WHERE user_id=?", uid).Scan(&n); err != nil || n != 0 {
		t.Fatalf("deleted workspace members = %d: %v", n, err)
	}
	var orgRole string
	if err := f.db.QueryRow("SELECT role FROM organization_members WHERE organization_id=? AND user_id=?", f.org, uid).Scan(&orgRole); err != nil || orgRole != "member" {
		t.Fatalf("org membership: %q %v", orgRole, err)
	}

	// A workspace from another organization on the invitation is not joined.
	f2 := newEmailFixture(t)
	plain := strings.Repeat("b", 64)
	digest := fmt.Sprintf("%x", sha256.Sum256([]byte(plain)))
	if _, err := f2.db.Exec(`INSERT INTO organization_invitations(id,invited_by,organization_id,email,role,token,status,expires_at,workspace_id,workspace_role)
		VALUES(?,?,?,?,?,?,?,?,?,?)`, uuid.New(), f2.owner, f2.org, "cross@example.org", "member", digest, "pending", "2099-01-01 00:00:00", f2.otherWS, "admin"); err != nil {
		t.Fatal(err)
	}
	uid2 := uuid.New()
	if _, err := f2.db.Exec("INSERT INTO authula.users VALUES(?,?,1)", uid2, "cross@example.org"); err != nil {
		t.Fatal(err)
	}
	if _, err := f2.db.Exec("INSERT INTO users VALUES(?,?)", uid2, "cross@example.org"); err != nil {
		t.Fatal(err)
	}
	*f2.caller = uid2
	payload, _ := json.Marshal(map[string]string{"token": plain})
	status, body, _ = f2.post(t, "/accept", string(payload))
	if status != 200 {
		t.Fatalf("accept: status %d: %v", status, body)
	}
	var m int
	if err := f2.db.QueryRow("SELECT COUNT(*) FROM workspace_members WHERE user_id=?", uid2).Scan(&m); err != nil || m != 0 {
		t.Fatalf("wrong-org workspace members = %d: %v", m, err)
	}
}

func TestAddMemberByEmailInvalidInputAndLookupFailure(t *testing.T) {
	f := newEmailFixture(t)
	for _, body := range []string{`{}`, `{"Email":"wrong"}`, fmt.Sprintf(`{"email":"target@example.org","user_id":"%s"}`, f.target)} {
		if status, _, header := f.post(t, f.addPath(), body); (status != 400 && status != 422) || header.Get("Cache-Control") != "no-store" {
			t.Fatalf("accepted %s", body)
		}
	}
	if _, err := f.db.Exec("ALTER TABLE users RENAME COLUMN email TO missing"); err != nil {
		t.Fatal(err)
	}
	status, _, header := f.post(t, f.addPath(), f.addBody("target@example.org", "admin"))
	if status != 500 || header.Get("Cache-Control") != "no-store" {
		t.Fatalf("lookup failure: %d %v", status, header)
	}
}

func TestAddMemberOutsiderErrorsMatch(t *testing.T) {
	f := newEmailFixture(t)
	for _, want := range []int{403, 409} {
		var previous map[string]any
		for _, email := range []string{"registered@example.org", "ghost@example.org"} {
			body := f.addBody(email, "member")
			*f.caller = f.wsAdmin
			if want == 409 {
				*f.caller = f.owner
				if status, _, _ := f.post(t, f.addPath(), body); status != 201 {
					t.Fatal(status)
				}
			}
			code, response, h := f.post(t, f.addPath(), body)
			if code != want || h.Get("Cache-Control") != "no-store" || (previous != nil && !reflect.DeepEqual(previous, response)) {
				t.Fatalf("unexpected %d %v", code, response)
			}
			previous = response
		}
	}
}

func TestAddMemberByEmailAmbiguousAddress(t *testing.T) {
	f := newEmailFixture(t)
	if _, err := f.db.Exec("UPDATE users SET email='Target@example.org' WHERE id=?", f.plain); err != nil {
		t.Fatal(err)
	}
	if code, _, _ := f.post(t, f.addPath(), f.addBody("target@example.org", "admin")); code != 409 {
		t.Fatalf("ambiguous member address returned %d", code)
	}
	var n int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM workspace_members WHERE user_id IN (?,?)", f.plain, f.target).Scan(&n); err != nil || n != 0 {
		t.Fatal(n, err)
	}
}

func TestAddMemberByEmailInvalidAddress(t *testing.T) {
	f := newEmailFixture(t)
	if code, _, _ := f.post(t, f.addPath(), f.addBody("O'Brien@example.org", "member")); code != 201 {
		t.Fatalf("apostrophe in address returned %d", code)
	}
	for _, email := range []string{"a..b@example.org", "a@foo..org", "a@-foo.org", strings.Repeat("a", 245) + "@example.org"} {
		if code, _, _ := f.post(t, f.addPath(), f.addBody(email, "member")); code != 422 {
			t.Errorf("address %q returned %d", email, code)
		}
	}
}
