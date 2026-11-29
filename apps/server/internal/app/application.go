package app

import (
	"database/sql"
	"log/slog"
	"sync/atomic"

	"cloudrive/server/internal/config"
	"cloudrive/server/internal/lib/connectors"
	"cloudrive/server/internal/oauth"
	"cloudrive/server/internal/repositories"

	"github.com/Authula/authula"
)

// Version is the build identifier injected at link time with
// -ldflags "-X cloudrive/server/internal/app.Version=..."; "dev" when unset.
var Version = "dev"

// Application is the dependency container handed to handlers and
// middlewares. Integrations with shared state live here — the cached
// connector registry (Connectors) and the OAuth token-refresh manager
// (OAuth) — while stateless ones are built from Config where they are used.
type Application struct {
	Config       config.Config
	Logger       *slog.Logger
	DB           *sql.DB
	Repositories repositories.Repositories
	Auth         *authula.Auth

	// Connectors caches one connector per storage account, rebuilding lazily
	// when AccountsVersion changes (see connectors.Registry.For).
	Connectors *connectors.Registry
	// OAuth refreshes expiring OAuth access tokens just-in-time, persisting
	// rotated tokens back into the account's vault row.
	OAuth *oauth.Manager

	// accountsVersion counts storage-account writes so the connector cache
	// knows to rebuild (see AccountsChanged).
	accountsVersion atomic.Int64
}

// AccountsChanged counts one more storage-account mutation; caches compare
// their generation against AccountsVersion and rebuild lazily.
func (a *Application) AccountsChanged() {
	a.accountsVersion.Add(1)
}

// AccountsVersion reports the current storage-account generation.
func (a *Application) AccountsVersion() int64 {
	return a.accountsVersion.Load()
}
