package lib

import (
	"database/sql"
	"os"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
)

func TestMigrationHistory(t *testing.T) {
	dsn := os.Getenv("TEST_DB_DSN")
	if dsn == "" {
		t.Skip("TEST_DB_DSN not set")
	}
	admin, err := OpenDB(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	schema := "migration_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	if _, err := admin.Exec("CREATE SCHEMA " + schema); err != nil {
		t.Fatal(err)
	}
	defer admin.Exec("DROP SCHEMA " + schema + " CASCADE")

	cfg, err := pgx.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.RuntimeParams["search_path"] = schema
	connect := func() *sql.DB {
		db := stdlib.OpenDB(*cfg)
		t.Cleanup(func() { db.Close() })
		db.SetMaxOpenConns(1)
		return db
	}

	// A table-only reset leaves this function behind.
	db := connect()
	if _, err := db.Exec(`CREATE FUNCTION invalidate_storage_account_usage() RETURNS trigger
		LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$`); err != nil {
		t.Fatal(err)
	}
	m, err := NewMigrator(db)
	if err != nil {
		t.Fatal(err)
	}
	if err := m.Migrate(15); err != nil {
		t.Fatal(err)
	}
	m.Close()

	// The new sequence can resume at 15. Old version 15 lacks provider presets.
	m, err = NewMigrator(connect())
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	if err := m.Migrate(40); err != nil {
		t.Fatal(err)
	}
	if err := m.Migrate(15); err != nil {
		t.Fatal(err)
	}
	if _, err := admin.Exec("DROP TABLE " + schema + ".workspace_provider_presets"); err != nil {
		t.Fatal(err)
	}
	if _, err := NewMigrator(connect()); err == nil || !strings.Contains(err.Error(), "previous release") {
		t.Fatalf("expected previous release upgrade instruction, got %v", err)
	}
}
