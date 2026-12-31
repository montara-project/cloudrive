package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"cloudrive/api/internal/config"

	authulamodels "github.com/Authula/authula/models"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/wait"
	"github.com/uptrace/bun"
)

// The columns the queries touch, with the defaults and trigger Authula's own
// migrations create.
const unverifiedSchema = `
CREATE TABLE users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE NOT NULL, email_verified boolean DEFAULT false);
CREATE TABLE accounts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, account_id text NOT NULL, provider_id text NOT NULL, access_token text,
	created_at timestamp NOT NULL DEFAULT clock_timestamp(), updated_at timestamp NOT NULL);
CREATE TABLE sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL);
CREATE TABLE verifications (user_id uuid, token text NOT NULL, type text NOT NULL);
CREATE FUNCTION touch() RETURNS trigger AS $$ BEGIN
	IF TG_OP = 'INSERT' THEN NEW.updated_at = NEW.created_at; ELSE NEW.updated_at = clock_timestamp(); END IF;
	RETURN NEW; END $$ LANGUAGE plpgsql;
CREATE TRIGGER touch BEFORE INSERT OR UPDATE ON accounts FOR EACH ROW EXECUTE FUNCTION touch();`

func startAuthulaDB(t *testing.T) *bun.DB {
	t.Helper()
	if testing.Short() {
		t.Skip("integration test (requires docker)")
	}
	container, err := testcontainers.GenericContainer(t.Context(), testcontainers.GenericContainerRequest{
		ContainerRequest: testcontainers.ContainerRequest{
			Image:        "postgres:18-alpine",
			Env:          map[string]string{"POSTGRES_PASSWORD": "test"},
			ExposedPorts: []string{"5432/tcp"},
			WaitingFor:   wait.ForLog("database system is ready to accept connections").WithOccurrence(2),
		},
		Started: true,
	})
	if err != nil {
		if strings.Contains(err.Error(), "Docker") {
			t.Skipf("docker unavailable: %v", err)
		}
		t.Fatalf("start postgres: %v", err)
	}
	testcontainers.CleanupContainer(t, container)
	endpoint, err := container.Endpoint(t.Context(), "")
	if err != nil {
		t.Fatal(err)
	}
	var cfg config.Config
	cfg.DB.DSN = "postgres://postgres:test@" + endpoint + "/postgres?sslmode=disable"
	db, err := newAuthulaDB(cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	if _, err := db.Exec(unverifiedSchema); err != nil {
		t.Fatal(err)
	}
	return db
}

func TestUnverifiedUsers(t *testing.T) {
	db := startAuthulaDB(t)
	s := unverifiedUsers{db: db, hashToken: func(token string) string { return "h:" + token }, secret: "s", webURL: "https://app.example.com"}

	value := func(query string, args ...any) string {
		t.Helper()
		var v string
		if err := db.NewRaw(query, args...).Scan(t.Context(), &v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	user := func(email string) string {
		return value(`INSERT INTO users (email) VALUES (?) RETURNING id`, email)
	}
	account := func(userID, provider, id string) {
		value(`INSERT INTO accounts (user_id, provider_id, account_id) VALUES (?, ?, ?) RETURNING id`, userID, provider, id)
	}
	session := func(userID string) string {
		return value(`INSERT INTO sessions (user_id) VALUES (?) RETURNING id`, userID)
	}
	state := func(userID string) string {
		return value(`SELECT email_verified || ' ' || (SELECT count(*) FROM sessions WHERE user_id = u.id) || ' ' ||
			coalesce((SELECT string_agg(account_id, ',' ORDER BY account_id) FROM accounts WHERE user_id = u.id), '') FROM users u WHERE id = ?`, userID)
	}
	want := func(userID, expected string) {
		t.Helper()
		if got := state(userID); got != expected {
			t.Errorf("state = %q, want %q", got, expected)
		}
	}

	t.Run("provider that proved the address evicts everyone else", func(t *testing.T) {
		id := user("owner@example.com")
		account(id, "email", "stranger-password")
		account(id, "github", "stranger-github")
		session(id)
		account(id, "github", "owner-github")
		current := session(id)
		if ok, err := s.claim(t.Context(), id, "github", current); err != nil || !ok {
			t.Fatalf("claim = %v, %v", ok, err)
		}
		want(id, "true 1 owner-github")
	})

	t.Run("user this sign-in created proves nothing", func(t *testing.T) {
		id := user("new@example.com")
		account(id, "microsoft", "ms-new")
		if ok, err := s.claim(t.Context(), id, "microsoft", session(id)); err != nil || ok {
			t.Fatalf("claim = %v, %v", ok, err)
		}
		want(id, "false 1 ms-new")
	})

	t.Run("a joined account still counts on its next sign-in", func(t *testing.T) {
		id := user("retry@example.com")
		account(id, "email", "stranger-password-3")
		account(id, "google", "owner-google")
		if _, err := db.Exec(`UPDATE accounts SET access_token = 'new' WHERE account_id = 'owner-google'`); err != nil {
			t.Fatal(err)
		}
		if ok, err := s.claim(t.Context(), id, "google", session(id)); err != nil || !ok {
			t.Fatalf("claim = %v, %v", ok, err)
		}
		want(id, "true 1 owner-google")
	})

	t.Run("the first account proves nothing, even when others joined", func(t *testing.T) {
		id := user("pending@example.com")
		account(id, "microsoft", "ms")
		account(id, "google", "owner")
		if _, err := db.Exec(`UPDATE accounts SET access_token = 'new' WHERE account_id = 'ms'`); err != nil {
			t.Fatal(err)
		}
		if ok, err := s.claim(t.Context(), id, "microsoft", session(id)); err != nil || ok {
			t.Fatalf("claim = %v, %v", ok, err)
		}
		want(id, "false 1 ms,owner")
	})

	t.Run("magic link evicts everyone else", func(t *testing.T) {
		id := user("magic@example.com")
		account(id, "email", "stranger-password-2")
		account(id, "microsoft", "stranger-ms")
		account(id, "magic-link", "magic@example.com")
		session(id)
		value(`INSERT INTO verifications VALUES (?, 'h:m', 'magic_link_sign_in_request') RETURNING token`, id)
		if err := s.reset(t.Context(), "unknown"); err != nil {
			t.Fatal(err)
		}
		want(id, "false 1 magic@example.com,stranger-ms,stranger-password-2")
		if err := s.reset(t.Context(), "m"); err != nil {
			t.Fatal(err)
		}
		want(id, "false 0 magic@example.com")
	})

	t.Run("verification link works only in the browser that asked", func(t *testing.T) {
		id := user("bound@example.com")
		account(id, "microsoft", "ms-bound")
		value(`INSERT INTO verifications VALUES (?, 'h:v', 'email_verification') RETURNING token`, id)
		open := func(cookies ...*http.Cookie) *authulamodels.RequestContext {
			req := httptest.NewRequest(http.MethodGet, "/v1/auth/email-password/verify-email?token=v", nil)
			for _, c := range cookies {
				req.AddCookie(c)
			}
			rc := &authulamodels.RequestContext{Request: req, Path: req.URL.Path}
			if !isEmailedLink(rc) {
				t.Fatal("hook did not match")
			}
			if err := s.openEmailedLink(rc); err != nil {
				t.Fatal(err)
			}
			return rc
		}
		if rc := open(); !rc.Handled || !strings.HasSuffix(rc.RedirectURL, "error=verify-browser") {
			t.Errorf("another browser: handled=%v redirect=%s", rc.Handled, rc.RedirectURL)
		}
		if rc := open(&http.Cookie{Name: verifyBrowserCookie, Value: s.browserProof("someone-else")}); !rc.Handled {
			t.Error("proof for another user accepted")
		}
		if rc := open(&http.Cookie{Name: verifyBrowserCookie, Value: s.browserProof(id)}); rc.Handled {
			t.Error("the browser that asked was refused")
		}
	})

	t.Run("mixed-case emails", func(t *testing.T) {
		mixed, twin := user("John@X.com"), user("Dup@x.com")
		user("dup@x.com")
		account(mixed, "email", "John@X.com")
		left, err := normalizeEmails(t.Context(), db)
		if err != nil || left != 1 {
			t.Fatalf("left = %d, %v", left, err)
		}
		want(mixed, "false 0 john@x.com")
		if got := value(`SELECT email FROM users WHERE id = ?`, mixed); got != "john@x.com" {
			t.Errorf("email = %s", got)
		}
		if got := value(`SELECT email FROM users WHERE id = ?`, twin); got != "Dup@x.com" {
			t.Errorf("colliding email changed to %s", got)
		}
	})
}
