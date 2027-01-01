package main

import (
	"testing"

	"cloudrive/api/internal/config"
)

func TestValidateSecurityFlags(t *testing.T) {
	t.Run("defaults pass and set default OIDC provider name", func(t *testing.T) {
		cfg := &config.Config{
			Auth: config.ConfigAuth{
				OIDC: config.ConfigOIDC{LinkExistingAccounts: true},
			},
		}
		if err := validateSecurityFlags(cfg); err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if cfg.Auth.OIDC.ProviderName != "Pocket ID" {
			t.Fatalf("ProviderName = %q, want %q", cfg.Auth.OIDC.ProviderName, "Pocket ID")
		}
	})

	t.Run("trusted proxies accepts IPs and CIDRs and rejects garbage", func(t *testing.T) {
		ok := &config.Config{
			App: config.ConfigApp{TrustedProxies: []string{"127.0.0.1", "10.0.0.0/8", "::1"}},
		}
		if err := validateSecurityFlags(ok); err != nil {
			t.Fatalf("unexpected error: %v", err)
		}

		bad := &config.Config{
			App: config.ConfigApp{TrustedProxies: []string{"not-an-ip"}},
		}
		if err := validateSecurityFlags(bad); err == nil {
			t.Fatal("expected error for malformed trusted proxy")
		}
	})

	t.Run("rate limit exempt IPs rejects invalid IP", func(t *testing.T) {
		ok := &config.Config{
			App: config.ConfigApp{RateLimitExemptIPs: []string{"127.0.0.1", "203.0.113.5"}},
		}
		if err := validateSecurityFlags(ok); err != nil {
			t.Fatalf("unexpected error: %v", err)
		}

		bad := &config.Config{
			App: config.ConfigApp{RateLimitExemptIPs: []string{"10.0.0.0/8"}},
		}
		if err := validateSecurityFlags(bad); err == nil {
			t.Fatal("expected error for non-IP entry in rate-limit-exempt-ips")
		}
	})

	t.Run("turnstile requires hostnames when active", func(t *testing.T) {
		activeNoHosts := &config.Config{
			Turnstile: config.ConfigTurnstile{Enabled: true, Secret: "sec"},
		}
		if err := validateSecurityFlags(activeNoHosts); err == nil {
			t.Fatal("expected error when turnstile is active without hostnames")
		}

		disabledWithSecret := &config.Config{
			Turnstile: config.ConfigTurnstile{Enabled: false, Secret: "sec"},
		}
		if err := validateSecurityFlags(disabledWithSecret); err != nil {
			t.Fatalf("disabled turnstile should not require hostnames: %v", err)
		}

		activeWithHosts := &config.Config{
			Turnstile: config.ConfigTurnstile{Enabled: true, Secret: "sec", Hostnames: []string{"app.example.com"}},
		}
		if err := validateSecurityFlags(activeWithHosts); err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
	})

	t.Run("OIDC requires issuer, client-id, and client-secret together", func(t *testing.T) {
		partial := &config.Config{
			Auth: config.ConfigAuth{
				OIDC: config.ConfigOIDC{
					Issuer:               "https://id.example.com",
					LinkExistingAccounts: true,
				},
			},
		}
		if err := validateSecurityFlags(partial); err == nil {
			t.Fatal("expected error when OIDC flags are partially set")
		}

		noLink := &config.Config{
			Auth: config.ConfigAuth{
				OIDC: config.ConfigOIDC{
					Issuer:               "https://id.example.com/",
					ClientID:             "cid",
					ClientSecret:         "csec",
					LinkExistingAccounts: false,
				},
			},
		}
		if err := validateSecurityFlags(noLink); err == nil {
			t.Fatal("expected error when oidc-link-existing-accounts=false")
		}

		valid := &config.Config{
			Auth: config.ConfigAuth{
				OIDC: config.ConfigOIDC{
					Issuer:               "https://id.example.com/",
					ClientID:             "cid",
					ClientSecret:         "csec",
					LinkExistingAccounts: true,
				},
			},
		}
		if err := validateSecurityFlags(valid); err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if valid.Auth.OIDC.Issuer != "https://id.example.com" {
			t.Fatalf("expected trailing slash trimmed, got %q", valid.Auth.OIDC.Issuer)
		}
	})
}

func TestPasswordLoginFailClosed(t *testing.T) {
	cfg := config.Config{
		Auth: config.ConfigAuth{
			OIDC: config.ConfigOIDC{
				Issuer:               "https://id.example.com",
				DisablePasswordLogin: true,
				DiscoveryFailed:      true,
			},
		},
	}
	if cfg.PasswordLogin() {
		t.Fatal("PasswordLogin must stay false when OIDC_DISABLE_PASSWORD_LOGIN is set even if discovery failed")
	}

	cfgNoOIDC := config.Config{
		Auth: config.ConfigAuth{
			OIDC: config.ConfigOIDC{DisablePasswordLogin: true},
		},
	}
	if !cfgNoOIDC.PasswordLogin() {
		t.Fatal("PasswordLogin should stay true when OIDC is not configured")
	}
}

func TestMagicLink(t *testing.T) {
	resend := config.ConfigResend{ApiKey: "re_key", FromEmail: "app@example.com"}
	for _, tc := range []struct {
		name string
		cfg  config.Config
		want bool
	}{
		{"resend configured", config.Config{Resend: resend}, true},
		{"disabled", config.Config{Resend: resend, Auth: config.ConfigAuth{DisableMagicLink: true}}, false},
		{"no resend", config.Config{}, false},
	} {
		if got := tc.cfg.MagicLink(); got != tc.want {
			t.Errorf("%s: MagicLink() = %v, want %v", tc.name, got, tc.want)
		}
	}
}
