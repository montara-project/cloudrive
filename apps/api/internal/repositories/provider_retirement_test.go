package repositories

import (
	"database/sql"
	"strings"
	"testing"

	"cloudrive/api/internal/seeders"
	"cloudrive/api/migrations"
)

func TestProviderRetirement(t *testing.T) {
	db, err := sql.Open("pgx", reposDatabase(t))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	truncateAccountTables(t, db)
	defer truncateAccountTables(t, db)
	user, org, ws, _ := seedAccountFixtures(t, db)
	if err = (seeders.ProviderSeeder{DB: db}).Seed(); err != nil {
		t.Fatal(err)
	}
	read := func(direction string) string {
		raw, err := migrations.FS.ReadFile("000014_remove_password_cloud_providers." + direction + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		return string(raw)
	}
	up, down := read("up"), read("down")
	for _, slug := range []string{"mega", "pcloud"} {
		t.Run(slug, func(t *testing.T) {
			tx, err := db.Begin()
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback()
			exec := func(q string, args ...any) {
				t.Helper()
				if _, err := tx.Exec(q, args...); err != nil {
					t.Fatal(err)
				}
			}
			catalog := func() string {
				var names string
				if err := tx.QueryRow("SELECT string_agg(slug,',' ORDER BY slug) FROM providers WHERE slug<>'harness_provider'").Scan(&names); err != nil {
					t.Fatal(err)
				}
				return names
			}
			want := "dropbox,google_drive,local,onedrive,s3_compatible,smb"
			if catalog() != want {
				t.Fatal("unexpected fresh catalog")
			}
			exec(down)
			exec("SAVEPOINT before_account")
			exec(`INSERT INTO storage_accounts(organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,deleted_at) SELECT $1,$2,id,$3,'fixture','test',now() FROM providers WHERE slug=$4`, org, ws, user, slug)
			if _, err = tx.Exec(up); err == nil || !strings.Contains(err.Error(), "linked accounts") {
				t.Fatal("migration did not protect accounts", err)
			}
			exec("ROLLBACK TO before_account")
			exec(up)
			if catalog() != want {
				t.Fatal("unexpected upgraded catalog")
			}
			if _, err = tx.Exec("INSERT INTO providers(slug,name,protocol,auth_type) VALUES($1,'retired',$1,'password')", slug); err == nil || !strings.Contains(err.Error(), "providers_protocol_check") {
				t.Fatal("retired protocol accepted", err)
			}
		})
	}
}
