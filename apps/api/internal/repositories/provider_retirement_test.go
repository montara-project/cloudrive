package repositories

import (
	"database/sql"
	"strings"
	"testing"

	"cloudrive/api/internal/seeders"
)

func TestProviderRetirement(t *testing.T) {
	db, err := sql.Open("pgx", reposDatabase(t))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	truncateAccountTables(t, db)
	defer truncateAccountTables(t, db)
	if err = (seeders.ProviderSeeder{DB: db}).Seed(); err != nil {
		t.Fatal(err)
	}
	var names string
	if err := db.QueryRow("SELECT string_agg(slug,',' ORDER BY slug) FROM providers").Scan(&names); err != nil {
		t.Fatal(err)
	}
	if names != "dropbox,google_drive,local,onedrive,s3_compatible,smb" {
		t.Fatal("unexpected fresh catalog", names)
	}
	for _, slug := range []string{"mega", "pcloud"} {
		_, err := db.Exec("INSERT INTO providers(slug,name,protocol,auth_type) VALUES($1,'retired',$1,'password')", slug)
		if err == nil || !strings.Contains(err.Error(), "providers_protocol_check") {
			t.Fatal("retired protocol accepted", slug, err)
		}
	}
}
