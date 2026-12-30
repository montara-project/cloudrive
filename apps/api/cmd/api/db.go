package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/golang-migrate/migrate/v4"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"

	"cloudrive/api/internal/config"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/seeders"
)

// connectDB opens an application pool. Migrations use lib.OpenDB, since they
// may need more time than these limits allow.
func connectDB(cfg *config.ConfigDB, searchPath string) (*sql.DB, error) {
	conn, err := pgx.ParseConfig(cfg.DSN)
	if err != nil {
		return nil, err
	}
	// A DSN can override both. Idle must exceed the longest provider call made
	// under tryProviderLock (90s), or that lock is lost halfway.
	for name, value := range map[string]string{
		"statement_timeout":                   "5min",
		"idle_in_transaction_session_timeout": "2min",
	} {
		if _, ok := conn.RuntimeParams[name]; !ok {
			conn.RuntimeParams[name] = value
		}
	}
	if searchPath != "" {
		conn.RuntimeParams["search_path"] = searchPath
	}

	db := stdlib.OpenDB(*conn)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		_ = db.Close()
		return nil, err
	}

	db.SetMaxOpenConns(cfg.MaxOpenConns)
	db.SetMaxIdleConns(cfg.MaxIdleConns)
	db.SetConnMaxIdleTime(cfg.MaxIdleTime)
	return db, nil
}

// repairHint explains how to clear a dirty schema. golang-migrate marks the
// version it was attempting dirty before it runs, so that number is the failed
// migration and the last one that fully applied is one below it; forcing to the
// failed number itself would skip that migration. Below the first migration
// nothing has been applied yet, which golang-migrate writes as -1.
func repairHint(failed uint) string {
	repair := int(failed) - 1
	if repair < 1 {
		repair = -1
	}
	return fmt.Sprintf(
		"migration %d failed and left the schema dirty; fix the cause, then run "+
			"`make db/migrations/force version=%d` and start again",
		failed, repair)
}

// migrateUp applies pending migrations on a dedicated connection, because
// closing the migrator also closes the *sql.DB it was given.
func migrateUp(cfg *config.ConfigDB, logger *slog.Logger) error {
	db, err := lib.OpenDB(cfg.DSN)
	if err != nil {
		return fmt.Errorf("connect for migrations: %w", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if err := lib.EnsurePublicSchema(ctx, db); err != nil {
		_ = db.Close()
		return err
	}

	m, err := lib.NewMigrator(db)
	if err != nil {
		_ = db.Close()
		return err
	}
	defer m.Close()

	if err := m.Up(); err != nil && !errors.Is(err, migrate.ErrNoChange) {
		// A failed migration leaves the row dirty, so report the repair
		// alongside the original cause instead of the bare driver error.
		if version, dirty, verr := m.Version(); verr == nil && dirty {
			return fmt.Errorf("%s: %w", repairHint(version), err)
		}
		var dirty migrate.ErrDirty
		if errors.As(err, &dirty) {
			return fmt.Errorf("%s: %w", repairHint(uint(dirty.Version)), err)
		}
		return fmt.Errorf("apply migrations: %w", err)
	}

	version, dirty, err := m.Version()
	if err != nil && !errors.Is(err, migrate.ErrNilVersion) {
		return fmt.Errorf("read schema version: %w", err)
	}
	if dirty {
		return errors.New(repairHint(version))
	}

	logger.Info("database schema up to date", "version", version)
	return nil
}

// seedAll runs every (idempotent) seeder on the application pool, the super
// user last.
func seedAll(db *sql.DB, superUser seeders.SuperUserSeeder, logger *slog.Logger) error {
	for _, s := range append(seeders.All(db), superUser) {
		logger.Info("running seeder", "name", s.Name())
		if err := s.Seed(); err != nil {
			return fmt.Errorf("%s seeder: %w", s.Name(), err)
		}
	}
	return nil
}
