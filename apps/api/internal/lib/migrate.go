package lib

import (
	"database/sql"
	"fmt"

	"github.com/golang-migrate/migrate/v4"
	migratepgx "github.com/golang-migrate/migrate/v4/database/pgx/v5"
	"github.com/golang-migrate/migrate/v4/source/iofs"

	"cloudrive/api/migrations"
)

// NewMigrator builds a golang-migrate instance over the embedded SQL files.
//
// Closing the returned migrator also closes db, so callers must pass a
// connection dedicated to migrations rather than the application pool.
func NewMigrator(db *sql.DB) (*migrate.Migrate, error) {
	// Versions 1–39 overlap the old history. Check before migrate marks a step dirty.
	_, err := db.Exec(`DO $$
	BEGIN
		IF to_regclass('schema_migrations') IS NULL THEN RETURN; END IF;
		IF EXISTS (
			SELECT FROM schema_migrations WHERE version BETWEEN 1 AND 39 AND NOT dirty AND (
				NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid = to_regclass('users')
					AND attname = 'privacy_prefs' AND NOT attisdropped)
				OR (version >= 5 AND to_regclass('workspace_provider_presets') IS NULL)
				OR to_regclass('account_directory_preferences') IS NOT NULL
			)
		) THEN
			RAISE EXCEPTION 'upgrade to schema version 40 with the previous release first';
		END IF;
	END $$`)
	if err != nil {
		return nil, fmt.Errorf("check migration history: %w", err)
	}

	src, err := iofs.New(migrations.FS, ".")
	if err != nil {
		return nil, fmt.Errorf("load embedded migrations: %w", err)
	}

	driver, err := migratepgx.WithInstance(db, &migratepgx.Config{})
	if err != nil {
		return nil, fmt.Errorf("build migration driver: %w", err)
	}

	m, err := migrate.NewWithInstance("iofs", src, "pgx5", driver)
	if err != nil {
		return nil, fmt.Errorf("init migrator: %w", err)
	}

	return m, nil
}
