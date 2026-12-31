package handlers

import (
	"bytes"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/config"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/secretbox"
	"cloudrive/api/internal/middlewares"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	_ "github.com/jackc/pgx/v5/stdlib"
)

// TestTestConnectionHTTP exercises the test-connection endpoint against an
// isolated migrated database plus a fake S3 server (TEST_EDIT_DSN).
func TestTestConnectionHTTP(t *testing.T) {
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
	// The fake S3 server is on loopback; opt in explicitly for this test.
	a.Config.Storage.AllowPrivateEndpoints = true
	owner, member, org, ws, pid, smbPid := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := db.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	for _, u := range []uuid.UUID{owner, member} {
		exec("INSERT INTO users(id,email,first_name) VALUES ($1,$2,'Test')", u, u.String()+"@example.invalid")
		defer exec("DELETE FROM users WHERE id=$1", u)
	}
	exec("INSERT INTO organizations(id,name,slug,created_by) VALUES ($1,'test',$2,$3)", org, org.String(), owner)
	defer exec("DELETE FROM organizations WHERE id=$1", org)
	exec("INSERT INTO organization_members(organization_id,user_id,role) VALUES ($1,$2,'owner')", org, owner)
	exec("INSERT INTO organization_members(organization_id,user_id,role) VALUES ($1,$2,'member')", org, member)
	exec("INSERT INTO workspaces(id,organization_id,name,slug,created_by) VALUES ($1,$2,'test','test',$3)", ws, org, owner)
	exec("INSERT INTO providers(id,slug,name,protocol,auth_type) VALUES ($1,$2,'Test','s3_compatible','access_key')", pid, pid.String())
	defer exec("DELETE FROM providers WHERE id=$1", pid)
	exec("INSERT INTO providers(id,slug,name,protocol,auth_type) VALUES ($1,$2,'SMB','smb','password')", smbPid, smbPid.String())
	defer exec("DELETE FROM providers WHERE id=$1", smbPid)

	fake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Amz-Request-Id", "request")
		bucket := strings.Trim(strings.SplitN(strings.TrimPrefix(r.URL.Path, "/"), "/", 2)[0], "/")
		switch bucket {
		case "missing-bucket":
			w.WriteHeader(http.StatusNotFound)
			fmt.Fprint(w, `<Error><Code>NoSuchBucket</Code></Error>`)
		case "denied-bucket":
			w.WriteHeader(http.StatusForbidden)
			fmt.Fprint(w, `<Error><Code>AccessDenied</Code></Error>`)
		default:
			fmt.Fprint(w, `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>ok-bucket</Name><MaxKeys>1</MaxKeys><IsTruncated>false</IsTruncated></ListBucketResult>`)
		}
	}))
	defer fake.Close()
	host := strings.TrimPrefix(fake.URL, "http://")

	h := storageAccountHandler{app: a}
	api := fiber.New(fiber.Config{ErrorHandler: middlewares.ErrorHandler(slog.Default())})
	var caller uuid.UUID
	api.Use(func(c fiber.Ctx) error { lib.ContextSetUID(c, caller); return c.Next() })
	api.Post("/test-connection", h.TestConnection)

	post := func(user, provider uuid.UUID, bucket string, want int, contains string) {
		t.Helper()
		caller = user
		body := fmt.Sprintf(`{"workspace_id":%q,"provider_id":%q,"credentials":{"endpoint":%q,"bucket":%q,"access_key_id":"k","secret_access_key":"private-secret"},"settings":{"secure":false,"region":"us-east-1"}}`,
			ws.String(), provider.String(), host, bucket)
		req := httptest.NewRequest("POST", "/test-connection", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		res, err := api.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		data, _ := io.ReadAll(res.Body)
		if bytes.Contains(data, []byte("private-secret")) {
			t.Fatal("leaked secret")
		}
		if res.StatusCode != want || !strings.Contains(string(data), contains) {
			t.Fatalf("got %d %s, want %d containing %q", res.StatusCode, data, want, contains)
		}
	}
	post(owner, pid, "ok-bucket", 200, `"ok":true`)
	post(member, pid, "ok-bucket", 403, "")
	post(owner, smbPid, "ok-bucket", 400, "S3-compatible")
	post(owner, pid, "my bucket", 400, "Invalid bucket name")
	post(owner, pid, "denied-bucket", 502, "Access denied")
	post(owner, pid, "missing-bucket", 502, "Bucket not found")

	var accounts int
	if err := db.QueryRow("SELECT count(*) FROM storage_accounts WHERE workspace_id=$1", ws).Scan(&accounts); err != nil {
		t.Fatal(err)
	}
	if accounts != 0 {
		t.Fatalf("test connection created %d accounts, want 0", accounts)
	}
}

// Connect rejects a blocked SMB host literal like an S3 endpoint, unless the
// server opted in to private endpoints.
func TestValidateStorageConfigSMBBlockedLiteral(t *testing.T) {
	p := models.Provider{Protocol: "smb"}
	raw := []byte(`{"host":"127.0.0.1","share":"media"}`)
	if err := validateStorageConfig(models.StorageAccount{}, p, raw, false); err == nil {
		t.Fatal("blocked SMB literal with setting off: want error")
	}
	if err := validateStorageConfig(models.StorageAccount{}, p, raw, true); err != nil {
		t.Fatalf("SMB literal with setting on: %v", err)
	}
	if err := validateStorageConfig(models.StorageAccount{}, p, []byte(`{"host":"nas.example.com","share":"media"}`), false); err != nil {
		t.Fatalf("public SMB hostname with setting off: %v", err)
	}
}
