package repositories

import (
	"database/sql"
	"fmt"
	"slices"
	"testing"

	"cloudrive/api/internal/config"
	"cloudrive/api/internal/models"

	"github.com/google/uuid"
)

// Rows of one statement share created_at, so only the id can order them.
func TestPagesOrderTiesByID(t *testing.T) {
	db, err := sql.Open("pgx", reposDatabase(t))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	truncateAccountTables(t, db)
	defer truncateAccountTables(t, db)
	user, org, ws, provider := seedAccountFixtures(t, db)
	const rows = 60
	for _, q := range []string{
		`INSERT INTO providers(id,slug,name,protocol,auth_type) SELECT gen_random_uuid(),'tie-'||i,'p','s3_compatible','access_key' FROM generate_series(1,%[5]d) i`,
		`INSERT INTO organizations(id,name,slug,created_by) SELECT gen_random_uuid(),'o','tie-'||i,'%[1]s' FROM generate_series(1,%[5]d) i`,
		`INSERT INTO organization_members(organization_id,user_id) SELECT id,'%[1]s' FROM organizations`,
		`INSERT INTO workspaces(id,organization_id,name,slug,created_by) SELECT gen_random_uuid(),'%[2]s','w','tie-'||i,'%[1]s' FROM generate_series(1,%[5]d) i`,
		`INSERT INTO storage_accounts(id,organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id)
 SELECT gen_random_uuid(),'%[2]s','%[3]s','%[4]s','%[1]s','a',i::text FROM generate_series(1,%[5]d) i`,
		`INSERT INTO s3_buckets(id,organization_id,workspace_id,name,storage_account_id,created_by) SELECT gen_random_uuid(),'%[2]s','%[3]s','tie-'||external_account_id,id,'%[1]s' FROM storage_accounts`,
		`INSERT INTO s3_credentials(id,organization_id,workspace_id,user_id,access_key_id,secret_key_encrypted,key_id)
 SELECT gen_random_uuid(),'%[2]s','%[3]s','%[1]s','tie-key-'||lpad(i::text,12,'0'),repeat('x',16),'v1' FROM generate_series(1,%[5]d) i`,
	} {
		if _, err := db.Exec(fmt.Sprintf(q, user, org, ws, provider, rows)); err != nil {
			t.Fatal(err)
		}
	}

	r, ctx := New(config.ConfigApp{}, db, nil), t.Context()
	check := func(name string, list func(ListParams) ([]uuid.UUID, error)) {
		t.Helper()
		var got []string
		for offset := 0; ; offset += 7 {
			page, err := list(ListParams{Offset: offset, Limit: 7})
			if err != nil {
				t.Fatal(name, err)
			}
			if len(page) == 0 {
				break
			}
			for _, id := range page {
				got = append(got, id.String())
			}
		}
		// The fixture row is older than the tied ones, so it comes last.
		if len(got) < rows || !slices.IsSorted(got[:rows]) {
			t.Errorf("%s: %d rows, ties not ordered by id", name, len(got))
		}
	}
	check("providers", func(p ListParams) ([]uuid.UUID, error) {
		v, err := r.Provider.List(ctx, p)
		return idsOf(v, func(x models.Provider) uuid.UUID { return x.ID }), err
	})
	check("organizations", func(p ListParams) ([]uuid.UUID, error) {
		v, err := r.Organization.List(ctx, p)
		return idsOf(v, func(x models.Organization) uuid.UUID { return x.ID }), err
	})
	check("user organizations", func(p ListParams) ([]uuid.UUID, error) {
		v, err := r.Organization.ListByUser(ctx, user, p)
		return idsOf(v, func(x models.Organization) uuid.UUID { return x.ID }), err
	})
	check("workspaces", func(p ListParams) ([]uuid.UUID, error) {
		v, err := r.Workspace.ListByOrganization(ctx, org, p)
		return idsOf(v, func(x models.Workspace) uuid.UUID { return x.ID }), err
	})
	check("accounts", func(p ListParams) ([]uuid.UUID, error) {
		v, err := r.StorageAccount.ListByWorkspace(ctx, ws, p)
		return idsOf(v, func(x models.StorageAccount) uuid.UUID { return x.ID }), err
	})
	check("buckets", func(p ListParams) ([]uuid.UUID, error) {
		v, err := r.S3Bucket.ListByWorkspace(ctx, ws, p)
		return idsOf(v, func(x models.S3Bucket) uuid.UUID { return x.ID }), err
	})
	check("credentials", func(p ListParams) ([]uuid.UUID, error) {
		v, err := r.S3Credential.ListByWorkspace(ctx, ws, p)
		return idsOf(v, func(x models.S3Credential) uuid.UUID { return x.ID }), err
	})

	// A busy S3 client must not write the credential row on every request.
	var id uuid.UUID
	if err := db.QueryRow(`SELECT id FROM s3_credentials LIMIT 1`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	touched := func(age string) (recent bool) {
		t.Helper()
		if _, err := db.Exec(`UPDATE s3_credentials SET last_used_at=now()-$2::interval WHERE id=$1`, id, age); err != nil {
			t.Fatal(err)
		}
		if err := r.S3Credential.TouchLastUsed(ctx, id); err != nil {
			t.Fatal(err)
		}
		if err := db.QueryRow(`SELECT last_used_at>now()-interval '10 seconds' FROM s3_credentials WHERE id=$1`, id).Scan(&recent); err != nil {
			t.Fatal(err)
		}
		return recent
	}
	if touched("30 seconds") || !touched("2 minutes") {
		t.Error("last_used_at must move at most once a minute")
	}
}

func idsOf[T any](rows []T, id func(T) uuid.UUID) []uuid.UUID {
	out := make([]uuid.UUID, len(rows))
	for i, row := range rows {
		out[i] = id(row)
	}
	return out
}
