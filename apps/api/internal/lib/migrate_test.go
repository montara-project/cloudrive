package lib

import (
	"database/sql"
	"errors"
	"os"
	"strings"
	"testing"

	"cloudrive/api/migrations"

	"github.com/golang-migrate/migrate/v4"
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
	devConnectUpgrade(t, m, connect)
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

// devConnectUpgrade rebuilds a dev database that ran the connect migrations as
// 42 and 43, and expects the next upgrade to add what main has there.
func devConnectUpgrade(t *testing.T, m *migrate.Migrate, connect func() *sql.DB) {
	t.Helper()
	if err := m.Migrate(41); err != nil {
		t.Fatal(err)
	}
	db := connect()
	for _, name := range []string{"000048_add_bucket_to_s3_credentials.up.sql", "000049_create_connect_grants.up.sql"} {
		step, err := migrations.FS.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(string(step)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := db.Exec("UPDATE schema_migrations SET version = 43"); err != nil {
		t.Fatal(err)
	}
	for range 2 { // the second run starts from the finished schema
		dev, err := NewMigrator(connect())
		if err != nil {
			t.Fatal(err)
		}
		if err := dev.Up(); err != nil && !errors.Is(err, migrate.ErrNoChange) {
			t.Fatal(err)
		}
		dev.Close()
	}
	var version int
	var complete bool
	if err := db.QueryRow(`SELECT version, to_regclass('upload_links') IS NOT NULL AND to_regclass('connect_grants') IS NOT NULL
		FROM schema_migrations`).Scan(&version, &complete); err != nil || version < 49 || !complete {
		t.Fatal("dev database was not upgraded:", version, complete, err)
	}
}
