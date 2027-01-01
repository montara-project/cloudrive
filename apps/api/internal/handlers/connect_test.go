package handlers

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"log/slog"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/config"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/secretbox"
	"cloudrive/api/internal/middlewares"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// TEST_EDIT_DSN points to an isolated migrated PostgreSQL database.
func TestConnectFlow(t *testing.T) {
	dsn := os.Getenv("TEST_EDIT_DSN")
	if dsn == "" {
		t.Skip("set TEST_EDIT_DSN for the connect flow")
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
	const redirect = "https://app.example.com/settings/storage"
	a := &app.Application{Repositories: repositories.New(config.ConfigApp{}, db, box)}
	a.Config.S3 = config.ConfigS3{APIPort: 9000, Region: "us-east-1", PublicEndpoint: "https://s3.example.com"}
	a.Config.ConnectApps = []config.ConnectApp{{ClientID: "tera-router", Name: "Tera Router", RedirectURI: redirect}}

	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := db.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	owner, member, org, ws, provider, account := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	for _, id := range []uuid.UUID{owner, member} {
		exec("INSERT INTO users(id,email,first_name) VALUES ($1,$2,'Test')", id, id.String()+"@example.invalid")
		defer exec("DELETE FROM users WHERE id=$1", id)
	}
	exec("INSERT INTO organizations(id,name,slug,created_by) VALUES ($1,'test',$2,$3)", org, org.String(), owner)
	defer exec("DELETE FROM organizations WHERE id=$1", org)
	exec("INSERT INTO organization_members(organization_id,user_id,role) VALUES ($1,$2,'owner'),($1,$3,'member')", org, owner, member)
	exec("INSERT INTO workspaces(id,organization_id,name,slug,created_by) VALUES ($1,$2,'test','test',$3)", ws, org, owner)
	exec("INSERT INTO providers(id,slug,name,protocol,auth_type) VALUES ($1,$2,'Test','s3_compatible','access_key')", provider, provider.String())
	defer exec("DELETE FROM providers WHERE id=$1", provider)
	if err := a.Repositories.StorageAccount.Create(t.Context(), models.StorageAccount{
		ID: account, OrganizationID: org, WorkspaceID: ws, ProviderID: provider, OwnerUserID: owner,
		DisplayName: "test", ExternalAccountID: "test", Status: "active",
	}, []byte(`{}`)); err != nil {
		t.Fatal(err)
	}
	defer exec("DELETE FROM storage_accounts WHERE id=$1", account)

	h := &s3GatewayHandler{app: a}
	uid := owner
	api := fiber.New(fiber.Config{ErrorHandler: middlewares.ErrorHandler(slog.Default())})
	api.Post("/token", h.ConnectToken)
	api.Use(func(c fiber.Ctx) error { lib.ContextSetUID(c, uid); return c.Next() })
	api.Get("/app", h.ConnectApp)
	api.Post("/authorize", h.ConnectAuthorize)
	request := func(method, path string, body, out any) int {
		t.Helper()
		raw, _ := json.Marshal(body)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
		res, err := api.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if out != nil {
			if err := json.NewDecoder(res.Body).Decode(&struct{ Data any }{out}); err != nil {
				t.Fatal(err)
			}
		}
		return res.StatusCode
	}

	verifier := strings.Repeat("v", 43)
	digest := sha256.Sum256([]byte(verifier))
	consent := dtos.ConnectAuthorizeRequest{
		ClientID: "tera-router", RedirectURI: redirect, WorkspaceID: ws, StorageAccountID: account,
		CodeChallenge: base64.RawURLEncoding.EncodeToString(digest[:]),
	}
	authorize := func() dtos.ConnectTokenRequest {
		t.Helper()
		var got struct{ Code string }
		if status := request("POST", "/authorize", consent, &got); status != 200 || got.Code == "" {
			t.Fatal("authorize:", status)
		}
		return dtos.ConnectTokenRequest{ClientID: "tera-router", RedirectURI: redirect, Code: got.Code, CodeVerifier: verifier}
	}
	refuse := func(name string, req dtos.ConnectTokenRequest, want int) {
		t.Helper()
		if got := request("POST", "/token", req, nil); got != want {
			t.Errorf("%s: got %d, want %d", name, got, want)
		}
	}

	if got := request("GET", "/app?client_id=tera-router&redirect_uri="+redirect, nil, nil); got != 200 {
		t.Error("registered app:", got)
	}
	if got := request("GET", "/app?client_id=tera-router&redirect_uri=https://evil.example/", nil, nil); got != 400 {
		t.Error("foreign redirect:", got)
	}
	foreign := consent
	foreign.RedirectURI = "https://evil.example/"
	if got := request("POST", "/authorize", foreign, nil); got != 400 {
		t.Error("authorize with a foreign redirect:", got)
	}
	uid = member
	if got := request("POST", "/authorize", consent, nil); got != 403 {
		t.Error("a plain member authorized:", got)
	}
	uid = owner

	code := authorize()
	var first, second dtos.ConnectTokenResponse
	if got := request("POST", "/token", code, &first); got != 200 {
		t.Fatal("token:", got)
	}
	if first.Endpoint != "https://s3.example.com" || first.Region != "us-east-1" || first.SecretAccessKey == "" || !strings.HasPrefix(first.Bucket, "tera-router-") {
		t.Fatalf("token: endpoint %q region %q bucket %q", first.Endpoint, first.Region, first.Bucket)
	}
	refuse("code used twice", code, 400)

	bucket, err := a.Repositories.S3Bucket.GetByName(t.Context(), first.Bucket)
	if err != nil || bucket.RootPrefix != "Tera Router/" || bucket.StorageAccountID.UUID != account {
		t.Fatal("bucket:", bucket, err)
	}
	credential, err := a.Repositories.S3Credential.GetActiveByAccessKeyID(t.Context(), first.AccessKeyID)
	if err != nil || credential.BucketID.UUID != bucket.ID || credential.WorkspaceID != ws {
		t.Fatal("key is not limited to the bucket:", err)
	}

	if got := request("POST", "/token", authorize(), &second); got != 200 {
		t.Fatal("reconnect:", got)
	}
	if second.Bucket != first.Bucket || second.AccessKeyID == first.AccessKeyID {
		t.Error("reconnect must reuse the bucket and issue a new key")
	}

	var third dtos.ConnectTokenResponse
	exec("UPDATE s3_credentials SET created_at = now() - interval '6 minutes' WHERE bucket_id=$1", bucket.ID)
	exec("UPDATE s3_credentials SET last_used_at = now() WHERE access_key_id=$1", first.AccessKeyID)
	if got := request("POST", "/token", authorize(), &third); got != 200 {
		t.Fatal("third connection:", got)
	}
	for key, want := range map[string]bool{first.AccessKeyID: true, second.AccessKeyID: false, third.AccessKeyID: true} {
		if _, err := a.Repositories.S3Credential.GetActiveByAccessKeyID(t.Context(), key); (err == nil) != want {
			t.Errorf("key %s active: %v, want %v", key, err == nil, want)
		}
	}

	wrong := authorize()
	good := wrong.CodeVerifier
	wrong.CodeVerifier = strings.Repeat("w", 43)
	refuse("wrong verifier", wrong, 400)
	wrong.CodeVerifier = good
	refuse("code after a wrong verifier", wrong, 400)

	late := authorize()
	exec("UPDATE connect_grants SET expires_at = now() - interval '1 second'")
	refuse("expired code", late, 400)

	demoted := authorize()
	exec("UPDATE organization_members SET role='member' WHERE user_id=$1", owner)
	refuse("user lost the admin role", demoted, 403)
	if _, err := a.Repositories.S3Credential.GetActiveByAccessKeyID(t.Context(), first.AccessKeyID); err == nil {
		t.Error("the connected key outlived the admin role")
	}
	exec("UPDATE s3_credentials SET bucket_id=NULL WHERE access_key_id=$1", third.AccessKeyID)
	if _, err := a.Repositories.S3Credential.GetActiveByAccessKeyID(t.Context(), third.AccessKeyID); err != nil {
		t.Error("a workspace key must not depend on the role:", err)
	}
	if err := a.Repositories.OrganizationMember.Delete(t.Context(), org, owner); err != nil {
		t.Fatal("remove member:", err)
	}
	if _, err := a.Repositories.S3Credential.GetActiveByAccessKeyID(t.Context(), third.AccessKeyID); err == nil {
		t.Error("the workspace key outlived the membership")
	}
	exec("INSERT INTO organization_members(organization_id,user_id,role) VALUES ($1,$2,'owner')", org, owner)
	if _, err := a.Repositories.S3Credential.GetActiveByAccessKeyID(t.Context(), first.AccessKeyID); err != nil {
		t.Error("the connected key must work again:", err)
	}

	var left int
	if err := db.QueryRow("SELECT count(*) FROM connect_grants").Scan(&left); err != nil || left != 0 {
		t.Error("grants left:", left, err)
	}
	exec("DELETE FROM s3_buckets WHERE id=$1", bucket.ID)
	if _, err := a.Repositories.S3Credential.GetActiveByAccessKeyID(t.Context(), first.AccessKeyID); err == nil {
		t.Error("the key outlived its bucket")
	}

	a.Config.S3 = config.ConfigS3{}
	if got := request("POST", "/authorize", consent, nil); got != 409 {
		t.Error("authorize without a gateway:", got)
	}
}
