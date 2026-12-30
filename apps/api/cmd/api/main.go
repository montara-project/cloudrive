package main

import (
	"context"
	"log/slog"
	"os"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/config"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/lib/secretbox"
	"cloudrive/api/internal/oauth"
	"cloudrive/api/internal/repositories"
	"cloudrive/api/internal/seeders"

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

	db, err := connectDB(&cfg.DB, "")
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
		GoogleClientID:        cfg.Google.ClientID,
		GoogleClientSecret:    cfg.Google.ClientSecret,
		OneDriveClientID:      cfg.OneDrive.ClientID,
		OneDriveClientSecret:  cfg.OneDrive.ClientSecret,
		OneDriveTenant:        cfg.OneDrive.Tenant,
		DropboxClientID:       cfg.Dropbox.ClientID,
		DropboxClientSecret:   cfg.Dropbox.ClientSecret,
		AuthBaseURL:           cfg.Auth.BaseURL,
		StagingDir:            cfg.S3.StagingDir,
		AllowPrivateEndpoints: cfg.Storage.AllowPrivateEndpoints,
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

	// OIDC endpoints come from the issuer's discovery document.
	resolveOIDC(&application.Config, logger)
	cfg = application.Config

	application.Auth = newAuthula(application, authulaDB)

	// Seeding follows Authula because the super user is created through it.
	if cfg.App.SeedOnBoot {
		superUser := seeders.SuperUserSeeder{
			DB:       db,
			Auth:     application.Auth.CoreServices(),
			Promote:  promoteSuperUser(application),
			Email:    cfg.App.SuperUser.Email,
			Password: cfg.App.SuperUser.Password,
		}
		if err := seedAll(db, superUser, logger); err != nil {
			application.Logger.Error("failed to run boot seeders", "error", err.Error())

			// First boot on a fresh database (typical in containers) fails on
			// missing application tables. Diagnose the failure and, when
			// MIGRATE_ON_BOOT is enabled, recover by applying migrations once.
			diagnoseBootFailure(application, err)

			if recoverWithMigrations(application, err) {
				if err := seedAll(db, superUser, logger); err != nil {
					application.Logger.Error("boot seeders still failing after on-boot migrations", "error", err.Error())
					os.Exit(1)
				}
				application.Logger.Info("first boot recovered: migrations applied and seeders completed")
			} else {
				os.Exit(1)
			}
		}
	}

	logger.Info("starting cloudrive api", "version", app.Version)

	if err := serve(application); err != nil {
		logger.Error("failed to start server", "error", err.Error())
		os.Exit(1)
	}
}
