package repositories

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"sync"
	"testing"

	"cloudrive/server/internal/lib"

	"github.com/golang-migrate/migrate/v4"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	_ "github.com/jackc/pgx/v5/stdlib"
)

// The harness mirrors the gateway harness of the sibling tera-router
// project: tests run against a real Postgres derived from TEST_DB_DSN, in a
// database dedicated to this package so parallel truncation elsewhere never
// collides. Without TEST_DB_DSN the tests skip.
var (
	reposOnce sync.Once
	reposDSN  string
	reposErr  error
)

// reposDatabase prepares the package's dedicated database once per binary.
func reposDatabase(t *testing.T) string {
	t.Helper()

	base := os.Getenv("TEST_DB_DSN")
	if base == "" {
		t.Skip("TEST_DB_DSN not set; skipping the repositories integration test")
	}

	reposOnce.Do(func() {
		reposDSN, reposErr = buildReposDatabase(base)
	})
	if reposErr != nil {
		t.Fatalf("prepare repositories database: %v", reposErr)
	}
	return reposDSN
}

// buildReposDatabase clones the TEST_DB_DSN's database name into
// <db>_repositories, creates it, and migrates it with the embedded files.
func buildReposDatabase(base string) (string, error) {
	cfg, err := pgx.ParseConfig(base)
	if err != nil {
		return "", fmt.Errorf("parse TEST_DB_DSN: %w", err)
	}
	cfg.RuntimeParams = map[string]string{}
	target := cfg.Copy()
	target.Database = cfg.Database + "_repositories"

	// The admin connection creates the database (idempotent for the common
	// case is not possible with CREATE DATABASE; an existing database is
	// reported as a duplicate error and tolerated below).
	admin := cfg.Copy()
	admin.Database = "postgres"
	adminDB, err := sql.Open("pgx", admin.ConnString())
	if err != nil {
		return "", err
	}
	defer adminDB.Close()
	if _, err := adminDB.Exec(fmt.Sprintf(`CREATE DATABASE %q`, target.Database)); err != nil {
		var pgErr *pgconn.PgError
		if !errors.As(err, &pgErr) || pgErr.Code != "42P04" {
			return "", err
		}
	}

	db, err := sql.Open("pgx", target.ConnString())
	if err != nil {
		return "", err
	}
	defer db.Close()

	ctx := context.Background()
	if err := lib.EnsurePublicSchema(ctx, db); err != nil {
		return "", fmt.Errorf("ensure public schema: %w", err)
	}
	m, err := lib.NewMigrator(db)
	if err != nil {
		return "", err
	}
	if err := m.Up(); err != nil && !errors.Is(err, migrate.ErrNoChange) {
		return "", fmt.Errorf("migrate: %w", err)
	}
	return target.ConnString(), nil
}
