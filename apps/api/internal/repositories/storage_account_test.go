package repositories

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"testing"

	"cloudrive/api/internal/config"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/secretbox"
	"cloudrive/api/internal/models"

	"github.com/google/uuid"
	_ "github.com/jackc/pgx/v5/stdlib"
)

// vaultKeySpec builds a random single-key vault spec, the same shape
// STORAGE_CREDENTIALS_KEYS takes.
func vaultKeySpec(t *testing.T) string {
	t.Helper()
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		t.Fatalf("key material: %v", err)
	}
	return "v1:" + base64.StdEncoding.EncodeToString(raw)
}

// seedAccountFixtures inserts the FK prerequisites of a storage account:
// one user, organization, workspace, and provider row.
func seedAccountFixtures(t *testing.T, db *sql.DB) (userID, orgID, wsID, providerID uuid.UUID) {
	t.Helper()
	ctx := context.Background()

	userID, orgID, wsID = uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	providerID = uuid.Must(uuid.NewV7())

	if _, err := db.ExecContext(ctx,
		`INSERT INTO users (id, email, first_name) VALUES ($1, $2, $3)`,
		userID, "harness-"+userID.String()+"@example.com", "Harness"); err != nil {
		t.Fatalf("seed user: %v", err)
	}
	if _, err := db.ExecContext(ctx,
		`INSERT INTO organizations (id, name, slug, created_by) VALUES ($1, $2, $3, $4)`,
		orgID, "Harness Org", "harness-org-"+orgID.String()[:8], userID); err != nil {
		t.Fatalf("seed organization: %v", err)
	}
	if _, err := db.ExecContext(ctx,
		`INSERT INTO workspaces (id, organization_id, name, slug, created_by) VALUES ($1, $2, $3, $4, $5)`,
		wsID, orgID, "Harness WS", "harness-ws-"+wsID.String()[:8], userID); err != nil {
		t.Fatalf("seed workspace: %v", err)
	}
	if _, err := db.ExecContext(ctx,
		`INSERT INTO providers (id, slug, name, protocol, auth_type) VALUES ($1, $2, $3, $4, $5)`,
		providerID, "harness_provider", "Harness Provider", "s3_compatible", "access_key"); err != nil {
		t.Fatalf("seed provider: %v", err)
	}
	return userID, orgID, wsID, providerID
}

// truncateAccountTables resets the tables the vault tests touch, so tests
// start from a known state regardless of run order.
func truncateAccountTables(t *testing.T, db *sql.DB) {
	t.Helper()
	if _, err := db.Exec(`TRUNCATE storage_account_secrets, storage_accounts, providers, workspaces, organizations, users CASCADE`); err != nil {
		t.Fatalf("truncate: %v", err)
	}
}

// TestStorageAccountVaultRoundtrip drives the vault end-to-end against real
// Postgres: create with encrypted credentials, read them back decrypted,
// rotate, and flip the status.
func TestStorageAccountVaultRoundtrip(t *testing.T) {
	dsn := reposDatabase(t)
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer db.Close()
	truncateAccountTables(t, db)

	box, err := secretbox.NewSecretBox(vaultKeySpec(t))
	if err != nil {
		t.Fatalf("vault: %v", err)
	}
	repos := New(config.ConfigApp{}, db, box)
	ctx := t.Context()

	userID, orgID, wsID, providerID := seedAccountFixtures(t, db)
	if p, err := repos.Provider.Get(ctx, providerID); err != nil {
		t.Fatalf("Get provider with NULL capabilities: %v", err)
	} else if string(p.Capabilities) != "{}" {
		t.Errorf("capabilities = %s, want {}", p.Capabilities)
	}

	account := models.StorageAccount{
		ID:                uuid.Must(uuid.NewV7()),
		OrganizationID:    orgID,
		WorkspaceID:       wsID,
		ProviderID:        providerID,
		OwnerUserID:       userID,
		DisplayName:       "Harness Drive",
		ExternalAccountID: "harness-ext-1",
		Settings:          json.RawMessage(`{"bucket":"harness"}`),
		Status:            "active",
	}
	first := []byte(`{"access_token":"at-1","refresh_token":"rt-1"}`)
	if err := repos.StorageAccount.Create(ctx, account, first); err != nil {
		t.Fatalf("Create: %v", err)
	}

	// The stored row decrypts back to the original credential document.
	raw, err := repos.StorageAccount.Credentials(ctx, account.ID)
	if err != nil {
		t.Fatalf("Credentials: %v", err)
	}
	var creds map[string]string
	if err := json.Unmarshal(raw, &creds); err != nil {
		t.Fatalf("roundtrip json: %v", err)
	}
	if creds["access_token"] != "at-1" || creds["refresh_token"] != "rt-1" {
		t.Errorf("roundtrip credentials = %v, want at-1/rt-1", creds)
	}

	// Rotation replaces the sealed document.
	if err := repos.StorageAccount.UpdateCredentials(ctx, account.ID, []byte(`{"access_token":"at-2","refresh_token":"rt-2"}`)); err != nil {
		t.Fatalf("UpdateCredentials: %v", err)
	}
	raw, err = repos.StorageAccount.Credentials(ctx, account.ID)
	if err != nil {
		t.Fatalf("Credentials after rotate: %v", err)
	}
	if string(raw) != `{"access_token":"at-2","refresh_token":"rt-2"}` {
		t.Errorf("rotated credentials = %s, want at-2/rt-2", raw)
	}

	// Status transitions persist.
	if err := repos.StorageAccount.UpdateStatus(ctx, account.ID, "expired"); err != nil {
		t.Fatalf("UpdateStatus: %v", err)
	}
	got, err := repos.StorageAccount.Get(ctx, account.ID)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if got.Status != "expired" {
		t.Errorf("status = %q, want expired", got.Status)
	}

	// GetWithProvider resolves the catalog row for connector construction.
	acc, provider, err := repos.StorageAccount.GetWithProvider(ctx, account.ID)
	if err != nil {
		t.Fatalf("GetWithProvider: %v", err)
	}
	if provider.Slug != "harness_provider" || acc.ID != account.ID {
		t.Errorf("GetWithProvider = %s/%s, want %s/harness_provider", acc.ID, provider.Slug, account.ID)
	}
}

func TestLocalFolderReservations(t *testing.T) {
	db, err := sql.Open("pgx", reposDatabase(t))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	truncateAccountTables(t, db)
	user, org, ws, p := seedAccountFixtures(t, db)
	if _, err = db.Exec("UPDATE providers SET protocol='local' WHERE id=$1", p); err != nil {
		t.Fatal(err)
	}
	box, _ := secretbox.NewSecretBox(vaultKeySpec(t))
	repo := New(config.ConfigApp{}, db, box)
	create := func(folder string) (uuid.UUID, error) {
		id := uuid.New()
		return id, repo.StorageAccount.Create(t.Context(), models.StorageAccount{ID: id, OrganizationID: org, WorkspaceID: ws, ProviderID: p, OwnerUserID: user, DisplayName: "test", ExternalAccountID: id.String(), Status: "active"}, []byte(`{"subfolder":"`+folder+`"}`))
	}
	if _, err = create("teams/design"); err != nil {
		t.Fatal(err)
	}
	for _, folder := range []string{"teams", "teams/design", "teams/design/sub"} {
		if _, err = create(folder); err == nil {
			t.Fatal("overlap", folder)
		}
	}
	sibling, err := create("teams/design2")
	if err != nil {
		t.Fatal(err)
	}
	if repo.StorageAccount.UpdateCredentials(t.Context(), sibling, []byte(`{"subfolder":"teams"}`)) == nil {
		t.Fatal("rotation overlapped")
	}
	if err := repo.StorageAccount.Delete(t.Context(), sibling); err != nil {
		t.Fatal(err)
	}
	if _, err := create("teams/design2/nested"); err != nil {
		t.Fatal(err)
	}
	if repo.StorageAccount.Restore(t.Context(), sibling) == nil {
		t.Fatal("restore overlapped")
	}
}

func TestVirtualMemberDisconnect(t *testing.T) {
	db, err := sql.Open("pgx", reposDatabase(t))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	truncateAccountTables(t, db)
	user, org, ws, p := seedAccountFixtures(t, db)
	box, _ := secretbox.NewSecretBox(vaultKeySpec(t))
	repo := New(config.ConfigApp{}, db, box)
	id := uuid.New()
	ctx := t.Context()
	if err = repo.StorageAccount.Create(ctx, models.StorageAccount{ID: id, OrganizationID: org, WorkspaceID: ws, ProviderID: p, OwnerUserID: user, DisplayName: "member", ExternalAccountID: id.String(), Status: "active"}, []byte("{}")); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`WITH pool AS (INSERT INTO virtual_pools(workspace_id,name) VALUES ($1,'Vault') RETURNING id)
 INSERT INTO virtual_pool_members(pool_id,account_id) SELECT id,$2 FROM pool`, ws, id); err != nil {
		t.Fatal(err)
	}
	if status, msg := apperr.From(repo.StorageAccount.Delete(ctx, id)); status != 409 {
		t.Fatalf("disconnect: %d %s", status, msg)
	}
	if _, err = repo.StorageAccount.Get(ctx, id); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("DELETE FROM virtual_pools WHERE workspace_id=$1", ws); err != nil {
		t.Fatal(err)
	}
	if err = repo.StorageAccount.Delete(ctx, id); err != nil {
		t.Fatal(err)
	}
}
