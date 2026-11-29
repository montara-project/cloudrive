package main

import (
	"context"
	"log/slog"
	"os"

	"cloudrive/server/internal/app"
	"cloudrive/server/internal/config"
	"cloudrive/server/internal/lib/connectors"
	"cloudrive/server/internal/lib/secretbox"
	"cloudrive/server/internal/oauth"
	"cloudrive/server/internal/repositories"

	"github.com/google/uuid"
)

func main() {
	var cfg config.Config
	parseFlag(&cfg)

	loggerLevel := slog.LevelInfo

	if cfg.App.Debug {
		loggerLevel = slog.LevelDebug
	}

	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{
		Level: loggerLevel,
	}))

	db, err := connectDB(&cfg.DB)
	if err != nil {
		logger.Error("failed to connect to database", "error", err.Error())
		os.Exit(1)
	}
	defer db.Close()

	// The credential vault seals provider credentials before they reach the
	// database; a missing or malformed key spec must stop the startup.
	box, err := secretbox.NewSecretBox(cfg.Storage.CredentialsKeys)
	if err != nil {
		logger.Error("failed to initialize provider credential encryption", "error", err.Error())
		os.Exit(1)
	}

	// Authula gets its own connection resolving to the dedicated authula
	// schema; its core and plugin migrations run inside newAuthula.
	authulaDB, err := newAuthulaDB(cfg)
	if err != nil {
		logger.Error("failed to prepare authula database", "error", err.Error())
		os.Exit(1)
	}
	defer authulaDB.Close()

	// Dependencies Injection
	application := &app.Application{
		Config:       cfg,
		Logger:       logger,
		DB:           db,
		Repositories: repositories.New(cfg.App, db, box),
	}

	// The connector registry caches one connector per storage account and
	// decrypts vault credentials only on cache misses; the OAuth manager
	// refreshes expiring tokens just-in-time and persists rotated tokens
	// back into the vault. Tokens is wired after the manager exists, because
	// the registry resolves the provider flows refreshes go through.
	application.Connectors = &connectors.Registry{
		GoogleClientID:       cfg.Google.ClientID,
		GoogleClientSecret:   cfg.Google.ClientSecret,
		OneDriveClientID:     cfg.OneDrive.ClientID,
		OneDriveClientSecret: cfg.OneDrive.ClientSecret,
		OneDriveTenant:       cfg.OneDrive.Tenant,
		DropboxClientID:      cfg.Dropbox.ClientID,
		DropboxClientSecret:  cfg.Dropbox.ClientSecret,
		ServerURL:            cfg.App.ServerURL,
		StagingDir:           cfg.S3.StagingDir,
		Credentials: func(ctx context.Context, accountID uuid.UUID) ([]byte, error) {
			return application.Repositories.StorageAccount.Credentials(ctx, accountID)
		},
		Version: application.AccountsVersion,
	}
	application.OAuth = oauth.NewManager(&application.Repositories.StorageAccount, application.Connectors.Flow, logger)
	application.Connectors.Tokens = application.OAuth

	// MIGRATE_ON_BOOT applies application migrations before anything reads or
	// writes the schema — including the super-user seed below, which would
	// otherwise be guaranteed to fail on a fresh database and only recover
	// reactively (see boot_recovery.go).
	applyMigrationsOnBoot(application)

	application.Auth = newAuthula(application, authulaDB)

	if err := ensureSuperUser(application); err != nil {
		application.Logger.Error("failed to ensure super user", "error", err.Error())

		// First boot on a fresh database (typical in containers) fails on
		// missing application tables. Diagnose the failure and, when
		// MIGRATE_ON_BOOT is enabled, recover by applying migrations once.
		diagnoseBootFailure(application, err)

		if recoverWithMigrations(application, err) {
			if err := ensureSuperUser(application); err != nil {
				application.Logger.Error("super user seeding still failing after on-boot migrations", "error", err.Error())
				os.Exit(1)
			}
			application.Logger.Info("first boot recovered: migrations applied and super user seeded")
		} else {
			os.Exit(1)
		}
	}

	logger.Info("starting cloudrive api", "version", app.Version)

	if err := serve(application); err != nil {
		logger.Error("failed to start server", "error", err.Error())
		os.Exit(1)
	}
}
