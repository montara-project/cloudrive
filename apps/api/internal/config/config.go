package config

import "time"

// Accepted App.Env values. Only EnvDevelopment enables development-only
// behaviour (the loopback rate-limit exemption). The default is
// EnvProduction, so forgetting ENV fails safe.
const (
	EnvDevelopment = "development"
	EnvStaging     = "staging"
	EnvProduction  = "production"
)

type Config struct {
	App      ConfigApp
	Auth     ConfigAuth
	DB       ConfigDB
	Resend   ConfigResend
	Google   ConfigGoogle
	OneDrive ConfigOneDrive
	Dropbox  ConfigDropbox
	S3       ConfigS3
	Storage  ConfigStorage
	Diag     ConfigDiag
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
	// BlockedIPs are refused outright. An IP failing authentication
	// IPBlockMaxFailures times within IPBlockDuration is blocked for
	// IPBlockDuration; 0 failures disables auto-blocking.
	BlockedIPs         []string
	IPBlockMaxFailures int
	IPBlockDuration    time.Duration
	SeedOnBoot         bool
	SuperUser          ConfigSuperUser
}

// ConfigSuperUser is the default super_user account seeded on boot when SeedOnBoot
// is enabled, parsed from the SUPER_USER flag in email:password form.
type ConfigSuperUser struct {
	Email    string
	Password string
}

// ConfigAuth configures Authula and public API callback URLs.
type ConfigAuth struct {
	// BaseURL is the public origin of this API (AUTH_BASE_URL), used by
	// Authula for auth email links and OAuth2 callbacks, and for storage
	// provider OAuth redirect URIs.
	BaseURL string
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

type ConfigGoogle struct {
	ClientID     string
	ClientSecret string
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
	ClientID     string
	ClientSecret string
	Region       string
	Endpoint     string
	Token        string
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
