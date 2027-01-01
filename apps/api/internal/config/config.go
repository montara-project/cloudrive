package config

import (
	"strings"
	"time"
)

// Accepted App.Env values. Only EnvDevelopment enables development-only
// behaviour (the loopback rate-limit exemption). The default is
// EnvProduction, so forgetting ENV fails safe.
const (
	EnvDevelopment = "development"
	EnvStaging     = "staging"
	EnvProduction  = "production"
)

// SessionCookieName is the cookie Authula issues on sign-in in development;
// outside development SessionCookieNameForEnv prefixes __Host-.
const SessionCookieName = "authula.session_token"

// SessionCookieNameForEnv returns the Authula session cookie name for env:
// outside development it carries the __Host- prefix (Secure, host-only,
// Path=/), preventing sibling subdomains from planting or fixating it.
func SessionCookieNameForEnv(env string) string {
	if env != EnvDevelopment {
		return "__Host-" + SessionCookieName
	}
	return SessionCookieName
}

type Config struct {
	App       ConfigApp
	Auth      ConfigAuth
	DB        ConfigDB
	Resend    ConfigResend
	Google    ConfigGoogle
	GitHub    ConfigGitHub
	Microsoft ConfigMicrosoft
	OneDrive  ConfigOneDrive
	Dropbox   ConfigDropbox
	S3        ConfigS3
	Storage   ConfigStorage
	// ConnectApps may ask users for a bucket; empty turns the flow off.
	ConnectApps []ConnectApp
	Turnstile   ConfigTurnstile
	Sentry      ConfigSentry
	Diag        ConfigDiag
}

// ConfigTurnstile wires Cloudflare Turnstile verification on the bot-prone
// auth endpoints (magic-link and password sign-in). Enabled=false switches
// the feature off entirely even when a Secret is configured; Hostnames is
// the siteverify hostname allowlist — the frontend origins the widget may
// run on (never localhost in production).
type ConfigTurnstile struct {
	Enabled   bool
	Secret    string
	Hostnames []string
}

// Active reports whether Turnstile verification runs: explicitly enabled
// and a secret configured — either one missing turns the check off.
func (t ConfigTurnstile) Active() bool { return t.Enabled && t.Secret != "" }

// ConfigSentry configures optional Sentry error/panic reporting.
type ConfigSentry struct {
	DSN string
}

type ConfigApp struct {
	Env                string
	Debug              bool
	Port               int
	MachineID          uint16
	Name               string
	Secret             string
	WebURL             string
	CORSAllowedOrigins string
	TrustedProxies     []string
	RateLimitExemptIPs []string
	// BlockedIPs are refused outright. An IP failing password sign-in
	// IPBlockMaxFailures times within IPBlockDuration is blocked for
	// IPBlockDuration; 0 failures disables auto-blocking.
	BlockedIPs         []string
	IPBlockMaxFailures int
	IPBlockDuration    time.Duration
	SeedOnBoot         bool
	SuperUser          ConfigSuperUser
}

// ConfigSuperUser is the default admin account seeded on boot when SeedOnBoot
// is enabled, parsed from the SUPER_USER flag in email:password form.
type ConfigSuperUser struct {
	Email    string
	Password string
}

// ConfigOIDC configures generic OIDC single sign-on (Pocket ID, Keycloak, …).
// An empty Issuer disables it.
type ConfigOIDC struct {
	Issuer               string
	ClientID             string
	ClientSecret         string
	ProviderName         string
	RedirectURL          string
	RequireEmailVerified bool
	DisablePasswordLogin bool
	LinkExistingAccounts bool
	AutoProvision        bool

	// Resolved at boot from the issuer's discovery document (not flags).
	AuthURL         string
	TokenURL        string
	UserInfoURL     string
	DiscoveryFailed bool
}

// Configured reports whether OIDC was configured (even if boot discovery failed).
func (o ConfigOIDC) Configured() bool { return o.Issuer != "" }

// Enabled reports whether OIDC sign-in is active (configured and discovery succeeded).
func (o ConfigOIDC) Enabled() bool { return o.Issuer != "" && !o.DiscoveryFailed }

// PasswordLogin reports whether email and password sign-in is accepted.
// It is enabled by default and is turned off only when OIDC_DISABLE_PASSWORD_LOGIN
// is set while OIDC is configured, even if boot OIDC discovery fails (fail-closed).
func (c Config) PasswordLogin() bool {
	return !(c.Auth.OIDC.DisablePasswordLogin && c.Auth.OIDC.Configured())
}

// MagicLink reports whether magic-link sign-in is offered: it needs Resend
// to mail the link, and DISABLE_MAGIC_LINK turns it off.
func (c Config) MagicLink() bool {
	return c.Resend.Enabled() && !c.Auth.DisableMagicLink
}

// ConfigAuth configures Authula and public API callback URLs.
type ConfigAuth struct {
	// BaseURL is the public origin of this API (AUTH_BASE_URL), used by
	// Authula for auth email links and OAuth2 callbacks, and for storage
	// provider OAuth redirect URIs.
	BaseURL          string
	DisableMagicLink bool
	OIDC             ConfigOIDC
}

type ConfigDB struct {
	DSN          string
	MaxOpenConns int
	MaxIdleConns int
	MaxIdleTime  time.Duration
}

type ConfigResend struct {
	ApiKey       string
	FromEmail    string
	DebugToEmail string
}

func (r ConfigResend) Enabled() bool {
	return r.ApiKey != "" && r.FromEmail != "" && !strings.Contains(strings.ToLower(r.ApiKey), "placeholder")
}

type ConfigGoogle struct {
	ClientID     string
	ClientSecret string
}

// ConfigGitHub is the GitHub OAuth app used for sign-in.
type ConfigGitHub struct {
	ClientID     string
	ClientSecret string
}

// ConfigMicrosoft is the Microsoft Entra app used for sign-in; ConfigOneDrive
// is the separate app the storage connector uses.
type ConfigMicrosoft struct {
	ClientID     string
	ClientSecret string
	// Tenant is the Microsoft authority tenant: "common" (default),
	// "consumers", "organizations", or a directory UUID.
	Tenant string
}

type ConfigOneDrive struct {
	ClientID     string
	ClientSecret string
	// Tenant is the Microsoft authority tenant: "common" (default),
	// "consumers", "organizations", or a directory UUID.
	Tenant string
}

type ConfigDropbox struct {
	ClientID     string
	ClientSecret string
}

type ConfigS3 struct {
	PublicEndpoint string
	ClientID       string
	ClientSecret   string
	Region         string
	Endpoint       string
	Token          string
	// APIPort is the S3 gateway's dedicated listen port; 0 disables the
	// gateway listener.
	APIPort int
	// StagingDir buffers multipart parts for backends without native
	// multipart support (e.g. Google Drive). Empty falls back to os.TempDir.
	StagingDir string
}

// ConfigStorage holds the key spec for the provider credential vault: comma
// separated "key_id:base64(32-byte key)" entries, the first of which encrypts
// new secrets while the rest remain available for decryption during rotation.
type ConfigStorage struct {
	CredentialsKeys string
	// AllowPrivateEndpoints permits S3 and SMB accounts to dial loopback/private addresses
	// (self-hosted MinIO, NAS shares). Off by default; metadata/link-local stay blocked.
	AllowPrivateEndpoints bool
}

// ConfigDiag controls boot failure diagnosis (TypeSafe Jev) and first-boot
// recovery in containers.
type ConfigDiag struct {
	// TypesafeAPIKey enables the Jev boot diagnosis; empty disables it and
	// the app degrades to deterministic remediation hints.
	TypesafeAPIKey string
	// TypesafeAPIURL overrides the TypeSafe endpoint (self-host / tests).
	TypesafeAPIURL string
	// MigrateOnBoot lets the server apply SQL migrations (via the migrate
	// binary) when boot fails on missing application tables.
	MigrateOnBoot bool
}
