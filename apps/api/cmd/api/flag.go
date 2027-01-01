package main

import (
	"flag"
	"fmt"
	"log"
	"net/netip"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"cloudrive/api/internal/config"
	"cloudrive/api/internal/seeders"
)

// Every flag defaults to its environment variable, so `make run` (which exports
// .env) and the container (which sets env) need no argument list; an explicit
// flag still wins over the environment.

func envString(key, fallback string) string {
	if v, ok := os.LookupEnv(key); ok {
		return v
	}
	return fallback
}

func envBool(key string, fallback bool) bool {
	v, ok := os.LookupEnv(key)
	if !ok || v == "" {
		return fallback
	}
	b, err := strconv.ParseBool(v)
	if err != nil {
		log.Fatalf("env %s: %q is not a boolean", key, v)
	}
	return b
}

func envInt(key string, fallback int) int {
	v, ok := os.LookupEnv(key)
	if !ok || v == "" {
		return fallback
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		log.Fatalf("env %s: %q is not an integer", key, v)
	}
	return n
}

func envUint(key string, fallback uint) uint {
	v, ok := os.LookupEnv(key)
	if !ok || v == "" {
		return fallback
	}
	n, err := strconv.ParseUint(v, 10, 0)
	if err != nil {
		log.Fatalf("env %s: %q is not an unsigned integer", key, v)
	}
	return uint(n)
}

func envDuration(key string, fallback time.Duration) time.Duration {
	v, ok := os.LookupEnv(key)
	if !ok || v == "" {
		return fallback
	}
	d, err := time.ParseDuration(v)
	if err != nil {
		log.Fatalf("env %s: %q is not a duration", key, v)
	}
	return d
}

func parseFlag(cfg *config.Config) {
	var machineID uint
	var trustedProxies string
	var rateLimitExemptIPs string
	var blockedIPs string
	var superUser string
	var turnstileHostnames string
	var connectApps string

	// App
	flag.UintVar(&machineID, "machine-id", envUint("MACHINE_ID", 0), "Machine ID")
	flag.StringVar(&cfg.App.Env, "env", envString("ENV", config.EnvProduction), "Environment: development, staging or production")
	flag.BoolVar(&cfg.App.Debug, "debug", envBool("DEBUG", false), "Debug mode")
	flag.IntVar(&cfg.App.Port, "port", envInt("PORT", 8080), "Port")
	flag.StringVar(&cfg.App.Name, "app-name", envString("APP_NAME", "gofi"), "App Name")
	flag.StringVar(&cfg.App.Secret, "app-secret", envString("APP_SECRET", ""), "App Secret (also used by Authula)")
	flag.StringVar(&cfg.App.CORSAllowedOrigins, "cors-allowed-origins", envString("CORS_ALLOWED_ORIGINS", "*"), "CORS Allowed Origins")
	flag.StringVar(&cfg.App.WebURL, "web-url", envString("WEB_URL", ""), "Public URL of the web UI (used for post-OAuth redirects)")
	flag.StringVar(&cfg.Auth.BaseURL, "auth-base-url", envString("AUTH_BASE_URL", ""), "Public URL of this API, used in auth email links and OAuth callbacks (default http://localhost:<port>)")
	flag.BoolVar(&cfg.Auth.DisableMagicLink, "disable-magic-link", envBool("DISABLE_MAGIC_LINK", false), "Turn off magic-link sign-in even when Resend is configured")
	// comma-separated CIDRs/IPs of reverse proxies whose X-Forwarded-For may be
	// trusted. Leave empty when the app is exposed directly.
	flag.StringVar(&trustedProxies, "trusted-proxies", envString("TRUSTED_PROXIES", ""), "Trusted proxy IPs/CIDRs (comma-separated)")
	flag.StringVar(&rateLimitExemptIPs, "rate-limit-exempt-ips", envString("RATE_LIMIT_EXEMPT_IPS", ""), "Comma-separated client IPs exempt from the rate limiter")

	// IP blocking: a static deny list, plus auto-blocking of IPs that keep
	// failing password sign-in (brute force).
	flag.StringVar(&blockedIPs, "blocked-ips", envString("BLOCKED_IPS", ""), "Blocked client IPs/CIDRs (comma-separated)")
	flag.IntVar(&cfg.App.IPBlockMaxFailures, "ip-block-max-failures", envInt("IP_BLOCK_MAX_FAILURES", 10), "Failed password sign-ins within ip-block-duration that block an IP; 0 disables auto-blocking")
	flag.DurationVar(&cfg.App.IPBlockDuration, "ip-block-duration", envDuration("IP_BLOCK_DURATION", 15*time.Minute), "Failure counting window and auto-block length")

	// Idempotent boot seeders (provider catalog + SUPER_USER).
	flag.BoolVar(&cfg.App.SeedOnBoot, "seed-on-boot", envBool("SEED_ON_BOOT", false), "Run the idempotent seeders before serving")
	flag.StringVar(&superUser, "super-user", envString("SUPER_USER", ""), "Super user created on boot when --seed-on-boot is set (email:password)")

	// Database
	flag.StringVar(&cfg.DB.DSN, "db-dsn", envString("DB_DSN", ""), "Database DSN")
	flag.IntVar(&cfg.DB.MaxOpenConns, "db-max-open-conns", envInt("DB_MAX_OPEN_CONNS", 25), "Database max open connections")
	flag.IntVar(&cfg.DB.MaxIdleConns, "db-max-idle-conns", envInt("DB_MAX_IDLE_CONNS", 25), "Database max idle connections")
	flag.DurationVar(&cfg.DB.MaxIdleTime, "db-max-idle-time", envDuration("DB_MAX_IDLE_TIME", 15*time.Minute), "Database max idle time")

	// Resend
	flag.StringVar(&cfg.Resend.ApiKey, "resend-api-key", envString("RESEND_API_KEY", ""), "Resend API key")
	flag.StringVar(&cfg.Resend.FromEmail, "resend-from-email", envString("RESEND_FROM_EMAIL", ""), "Resend from email")
	flag.StringVar(&cfg.Resend.DebugToEmail, "resend-debug-to-email", envString("RESEND_DEBUG_TO_EMAIL", ""), "Resend debug to email")

	// Google (used by Authula's OAuth2 plugin and the Google Drive connector)
	flag.StringVar(&cfg.Google.ClientID, "google-client-id", envString("GOOGLE_CLIENT_ID", ""), "Google client ID")
	flag.StringVar(&cfg.Google.ClientSecret, "google-client-secret", envString("GOOGLE_CLIENT_SECRET", ""), "Google client secret")

	// GitHub and Microsoft (sign-in only)
	flag.StringVar(&cfg.GitHub.ClientID, "github-client-id", envString("GITHUB_CLIENT_ID", ""), "GitHub sign-in client ID")
	flag.StringVar(&cfg.GitHub.ClientSecret, "github-client-secret", envString("GITHUB_CLIENT_SECRET", ""), "GitHub sign-in client secret")
	flag.StringVar(&cfg.Microsoft.ClientID, "microsoft-client-id", envString("MICROSOFT_CLIENT_ID", ""), "Microsoft sign-in client ID")
	flag.StringVar(&cfg.Microsoft.ClientSecret, "microsoft-client-secret", envString("MICROSOFT_CLIENT_SECRET", ""), "Microsoft sign-in client secret")
	flag.StringVar(&cfg.Microsoft.Tenant, "microsoft-tenant", envString("MICROSOFT_TENANT_ID", "common"), "Microsoft sign-in tenant (common|consumers|organizations|directory id)")

	// OIDC: generic single sign-on (Pocket ID, Keycloak, …); empty issuer disables it.
	flag.StringVar(&cfg.Auth.OIDC.Issuer, "oidc-issuer", envString("OIDC_ISSUER", ""), "OIDC issuer URL (Pocket ID, Keycloak, …); empty disables OIDC sign-in")
	flag.StringVar(&cfg.Auth.OIDC.ClientID, "oidc-client-id", envString("OIDC_CLIENT_ID", ""), "OIDC client ID")
	flag.StringVar(&cfg.Auth.OIDC.ClientSecret, "oidc-client-secret", envString("OIDC_CLIENT_SECRET", ""), "OIDC client secret")
	flag.StringVar(&cfg.Auth.OIDC.ProviderName, "oidc-provider-name", envString("OIDC_PROVIDER_NAME", ""), "OIDC provider name on the login button (default \"Pocket ID\")")
	flag.StringVar(&cfg.Auth.OIDC.RedirectURL, "oidc-redirect-url", envString("OIDC_REDIRECT_URL", ""), "OIDC callback URL registered at the provider; derived from auth-base-url when empty")
	flag.BoolVar(&cfg.Auth.OIDC.RequireEmailVerified, "oidc-require-email-verified", envBool("OIDC_REQUIRE_EMAIL_VERIFIED", true), "Require a provider-verified email on OIDC sign-ins")
	flag.BoolVar(&cfg.Auth.OIDC.DisablePasswordLogin, "oidc-disable-password-login", envBool("OIDC_DISABLE_PASSWORD_LOGIN", false), "Refuse password sign-in while OIDC is configured")
	flag.BoolVar(&cfg.Auth.OIDC.LinkExistingAccounts, "oidc-link-existing-accounts", envBool("OIDC_LINK_EXISTING_ACCOUNTS", true), "Let an OIDC sign-in attach to an existing user with the same verified email")
	flag.BoolVar(&cfg.Auth.OIDC.AutoProvision, "oidc-auto-provision", envBool("OIDC_AUTO_PROVISION", true), "Create a user for an OIDC sign-in whose verified email matches no existing user")

	// OneDrive (Microsoft Graph OAuth2, storage provider connector)
	flag.StringVar(&cfg.OneDrive.ClientID, "onedrive-client-id", envString("ONEDRIVE_CLIENT_ID", ""), "OneDrive client ID")
	flag.StringVar(&cfg.OneDrive.ClientSecret, "onedrive-client-secret", envString("ONEDRIVE_CLIENT_SECRET", ""), "OneDrive client secret")
	flag.StringVar(&cfg.OneDrive.Tenant, "onedrive-tenant", envString("ONEDRIVE_TENANT_ID", "common"), "OneDrive authority tenant (common|consumers|organizations|directory id)")

	// Dropbox (OAuth2, storage provider connector)
	flag.StringVar(&cfg.Dropbox.ClientID, "dropbox-client-id", envString("DROPBOX_CLIENT_ID", ""), "Dropbox client ID")
	flag.StringVar(&cfg.Dropbox.ClientSecret, "dropbox-client-secret", envString("DROPBOX_CLIENT_SECRET", ""), "Dropbox client secret")

	// S3
	flag.StringVar(&cfg.S3.ClientID, "s3-client-id", envString("S3_CLIENT_ID", ""), "S3 client ID")
	flag.StringVar(&cfg.S3.ClientSecret, "s3-client-secret", envString("S3_CLIENT_SECRET", ""), "S3 client secret")
	flag.StringVar(&cfg.S3.Region, "s3-region", envString("S3_REGION", ""), "S3 region")
	flag.StringVar(&cfg.S3.Endpoint, "s3-endpoint", envString("S3_ENDPOINT", ""), "S3 endpoint")
	flag.StringVar(&cfg.S3.Token, "s3-token", envString("S3_TOKEN", ""), "S3 token")

	flag.StringVar(&connectApps, "connect-apps", envString("CONNECT_APPS", ""), "Apps that may ask users for a bucket, as comma-separated client_id|name|redirect_uri")

	// S3-compatible gateway: separate listener speaking the S3 REST dialect
	// (SigV4, path-style, XML). 0 disables the gateway listener.
	flag.StringVar(&cfg.S3.PublicEndpoint, "s3-public-endpoint", s3ClientEndpoint(), "Public origin of the path-style S3 gateway")
	flag.IntVar(&cfg.S3.APIPort, "s3-api-port", envInt("S3_API_PORT", 9000), "S3 gateway listen port; 0 disables it")
	flag.StringVar(&cfg.S3.StagingDir, "s3-staging-dir", envString("S3_STAGING_DIR", ""), "Staging directory for multipart uploads to non-passthrough backends")

	// Storage provider credential vault: comma-separated key_id:base64 entries
	// (32-byte keys); the first entry encrypts new secrets.
	flag.StringVar(&cfg.Storage.CredentialsKeys, "storage-credentials-keys", envString("STORAGE_CREDENTIALS_KEYS", ""), "Provider credential encryption keys (key_id:base64(32-byte key), comma-separated)")
	flag.BoolVar(&cfg.Storage.AllowPrivateEndpoints, "storage-allow-private-endpoints", envBool("STORAGE_ALLOW_PRIVATE_ENDPOINTS", false), "Allow S3 and SMB accounts to dial loopback/private addresses (self-hosted MinIO, NAS shares); metadata/link-local stay blocked")

	// Turnstile: bot verification on the email-sending and password auth
	// endpoints. Empty secret or TURNSTILE_ENABLED=false disables verification.
	flag.BoolVar(&cfg.Turnstile.Enabled, "turnstile-enabled", envBool("TURNSTILE_ENABLED", true), "Verify Turnstile tokens on gated sign-in endpoints (false bypasses even with a secret set)")
	flag.StringVar(&cfg.Turnstile.Secret, "turnstile-secret", envString("TURNSTILE_SECRET", ""), "Cloudflare Turnstile widget secret (empty disables verification)")
	flag.StringVar(&turnstileHostnames, "turnstile-hostnames", envString("TURNSTILE_HOSTNAMES", ""), "Comma-separated frontend hostnames the Turnstile widget may run on (required with turnstile-secret)")

	// Sentry
	flag.StringVar(&cfg.Sentry.DSN, "sentry-dsn", envString("SENTRY_DSN", ""), "Sentry DSN (empty disables Sentry)")

	// Boot diagnostics (TypeSafe Jev) and container first-run recovery.
	flag.StringVar(&cfg.Diag.TypesafeAPIKey, "typesafe-api-key", envString("TYPESAFE_API_KEY", ""), "TypeSafe API key enabling Jev boot failure diagnosis (optional)")
	flag.StringVar(&cfg.Diag.TypesafeAPIURL, "typesafe-api-url", envString("TYPESAFE_API_URL", ""), "TypeSafe API base URL override (optional)")
	flag.BoolVar(&cfg.Diag.MigrateOnBoot, "migrate-on-boot", envBool("MIGRATE_ON_BOOT", false), "Apply SQL migrations automatically when boot fails on missing application tables (container first-run)")

	flag.Parse()

	uint16Max := uint(1<<16 - 1)
	if machineID > uint16Max {
		log.Fatal("flag machine-id can only handle uint16")
		return
	}

	cfg.App.MachineID = uint16(machineID)

	cfg.App.TrustedProxies = splitList(trustedProxies)
	cfg.App.RateLimitExemptIPs = splitList(rateLimitExemptIPs)
	cfg.App.BlockedIPs = splitList(blockedIPs)
	cfg.Turnstile.Hostnames = splitList(turnstileHostnames)

	apps, err := config.ParseConnectApps(splitList(connectApps))
	if err != nil {
		log.Fatalf("flag connect-apps: %v", err)
	}
	cfg.ConnectApps = apps
	if len(apps) > 0 && !publicS3Mode() {
		log.Println("CONNECT_APPS is set but S3_GATEWAY_MODE is not public: apps get S3_INTERNAL_ENDPOINT and may not reach it")
	}

	// strings.Cut splits on the first colon only, so the password itself may
	// contain colons; the email may not. Validated in validateFlag when
	// --seed-on-boot is enabled.
	cfg.App.SuperUser.Email, cfg.App.SuperUser.Password, _ = strings.Cut(superUser, ":")

	if cfg.Auth.BaseURL == "" {
		cfg.Auth.BaseURL = fmt.Sprintf("http://localhost:%d", cfg.App.Port)
	}

	validateFlag(cfg)
}

func validateFlag(cfg *config.Config) {
	if cfg.App.Env == "" {
		log.Println("flag environment is marked as local")
	}

	if cfg.App.MachineID == 0 {
		log.Fatal("flag machine-id must be provided and cannot be 0")
	}

	if cfg.App.Secret == "" {
		log.Fatal("flag app-secret must be provided")
	}

	if cfg.App.WebURL == "" {
		log.Fatal("flag web-url must be provided")
	}
	cfg.App.WebURL = strings.TrimSuffix(cfg.App.WebURL, "/")

	if u, err := url.Parse(cfg.Auth.BaseURL); err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || (u.Path != "" && u.Path != "/") {
		log.Fatalf("flag auth-base-url: %q must be an origin like https://api.example.com", cfg.Auth.BaseURL)
	}
	cfg.Auth.BaseURL = strings.TrimSuffix(cfg.Auth.BaseURL, "/")

	if cfg.DB.DSN == "" {
		log.Fatal("flag db-dsn must be provided")
	}

	if cfg.App.SeedOnBoot {
		if err := seeders.ValidateSuperUser(cfg.App.SuperUser.Email, cfg.App.SuperUser.Password); err != nil {
			log.Fatalf("flag super-user %v", err)
		}
	}

	// Fail closed: without encryption keys the server must not start, or
	// provider credentials could end up stored in plaintext.
	if cfg.Storage.CredentialsKeys == "" {
		log.Fatal("flag storage-credentials-keys must be provided (see STORAGE_CREDENTIALS_KEYS in .env.example)")
	}

	if err := validateSecurityFlags(cfg); err != nil {
		log.Fatal(err)
	}
}

// validateSecurityFlags validates proxy, rate-limit, Turnstile, and OIDC flags
// at boot so malformed entries fail fast with a readable error instead of
// panicking inside Fiber or breaking auth at runtime.
func validateSecurityFlags(cfg *config.Config) error {
	for _, p := range cfg.App.TrustedProxies {
		if _, err := netip.ParseAddr(p); err != nil {
			if _, err := netip.ParsePrefix(p); err != nil {
				return fmt.Errorf("flag trusted-proxies: %q is not an IP address or CIDR", p)
			}
		}
	}

	for _, ip := range cfg.App.RateLimitExemptIPs {
		if _, err := netip.ParseAddr(ip); err != nil {
			return fmt.Errorf("flag rate-limit-exempt-ips: %q is not an IP address", ip)
		}
	}

	if cfg.Turnstile.Active() && len(cfg.Turnstile.Hostnames) == 0 {
		return fmt.Errorf("flag turnstile-hostnames must be provided when turnstile-secret is set")
	}

	if (cfg.GitHub.ClientID == "") != (cfg.GitHub.ClientSecret == "") {
		return fmt.Errorf("flags github-client-id and github-client-secret must be provided together")
	}
	if (cfg.Microsoft.ClientID == "") != (cfg.Microsoft.ClientSecret == "") {
		return fmt.Errorf("flags microsoft-client-id and microsoft-client-secret must be provided together")
	}

	oidc := &cfg.Auth.OIDC
	oidcSet := []bool{oidc.Issuer != "", oidc.ClientID != "", oidc.ClientSecret != ""}
	if oidcSet[0] != oidcSet[1] || oidcSet[1] != oidcSet[2] {
		return fmt.Errorf("flags oidc-issuer, oidc-client-id and oidc-client-secret must be provided together")
	}
	if oidc.Configured() {
		if u, err := url.Parse(oidc.Issuer); err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			return fmt.Errorf("flag oidc-issuer: %q must be an absolute http(s) URL like https://id.example.com", oidc.Issuer)
		}
		oidc.Issuer = strings.TrimSuffix(oidc.Issuer, "/")
		if oidc.RedirectURL != "" {
			if u, err := url.Parse(oidc.RedirectURL); err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
				return fmt.Errorf("flag oidc-redirect-url: %q must be an absolute http(s) URL", oidc.RedirectURL)
			}
		}
		if !oidc.LinkExistingAccounts {
			return fmt.Errorf("flag oidc-link-existing-accounts=false is not supported: Authula always links a verified email to its existing user")
		}
	}
	if oidc.ProviderName == "" {
		oidc.ProviderName = "Pocket ID"
	}

	return nil
}

// splitList splits a comma-separated flag value, dropping empty entries.
func splitList(value string) []string {
	var items []string
	for _, item := range strings.Split(value, ",") {
		if trimmed := strings.TrimSpace(item); trimmed != "" {
			items = append(items, trimmed)
		}
	}
	return items
}

// Standalone deployments can still configure just S3_PUBLIC_ENDPOINT.
// Managed deployments use the same mode for the edge and client settings.
func s3ClientEndpoint() string {
	if publicS3Mode() {
		return os.Getenv("S3_PUBLIC_ENDPOINT")
	}
	return os.Getenv("S3_INTERNAL_ENDPOINT")
}

func publicS3Mode() bool {
	mode := os.Getenv("S3_GATEWAY_MODE")
	return mode == "" || mode == "public"
}
