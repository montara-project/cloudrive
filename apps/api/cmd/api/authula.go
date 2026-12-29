package main

import (
	"context"
	"database/sql"
	"errors"
	"net/url"
	"slices"
	"strings"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/config"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/email"
	"cloudrive/api/internal/middlewares"
	appmodels "cloudrive/api/internal/models"

	authula "github.com/Authula/authula"
	authulaconfig "github.com/Authula/authula/config"
	"github.com/Authula/authula/events"
	authulamodels "github.com/Authula/authula/models"
	bearerplugin "github.com/Authula/authula/plugins/bearer"
	emailplugin "github.com/Authula/authula/plugins/email"
	emailpasswordplugin "github.com/Authula/authula/plugins/email-password"
	emailpasswordplugintypes "github.com/Authula/authula/plugins/email-password/types"
	emailplugintypes "github.com/Authula/authula/plugins/email/types"
	jwtplugin "github.com/Authula/authula/plugins/jwt"
	jwtplugintypes "github.com/Authula/authula/plugins/jwt/types"
	magiclinkplugin "github.com/Authula/authula/plugins/magic-link"
	magiclinkplugintypes "github.com/Authula/authula/plugins/magic-link/types"
	oauth2plugin "github.com/Authula/authula/plugins/oauth2"
	oauth2plugintypes "github.com/Authula/authula/plugins/oauth2/types"
	sessionplugin "github.com/Authula/authula/plugins/session"
	"github.com/google/uuid"
	"github.com/uptrace/bun"
	"github.com/uptrace/bun/dialect/pgdialect"
)

// authBasePath is the prefix under which Authula serves every auth endpoint
// (sign-up, sign-in, magic link, OAuth2, /me, sign-out, ...) — every Authula
// endpoint must carry the /v1/auth prefix.
const authBasePath = "/v1/auth"

// isAppAuthRoute reports app-owned routes under authBasePath that must skip
// the Authula adapter (which would 404 unknown paths) and keep Fiber CORS.
func isAppAuthRoute(path string) bool {
	return path == authBasePath+"/providers"
}

// authulaSchema keeps Authula's tables (its own users, sessions, accounts,
// verifications) out of the application's public schema, whose users/sessions
// tables have a different shape.
const authulaSchema = "authula"

// newAuthulaDB opens a dedicated Postgres connection for Authula that resolves
// unqualified table names inside the authula schema. The schema is created
// ahead of Authula's migrations, which would otherwise hit the application's
// existing users/sessions tables via CREATE TABLE IF NOT EXISTS and silently
// no-op.
func newAuthulaDB(cfg config.Config) (*bun.DB, error) {
	admin, err := sql.Open("pgx", cfg.DB.DSN)
	if err != nil {
		return nil, err
	}
	defer admin.Close()

	if _, err := admin.Exec("CREATE SCHEMA IF NOT EXISTS " + authulaSchema); err != nil {
		return nil, err
	}

	dsn := cfg.DB.DSN
	if strings.Contains(dsn, "?") {
		dsn += "&search_path=" + authulaSchema
	} else {
		dsn += "?search_path=" + authulaSchema
	}

	sqldb, err := sql.Open("pgx", dsn)
	if err != nil {
		return nil, err
	}

	sqldb.SetMaxOpenConns(cfg.DB.MaxOpenConns)
	sqldb.SetMaxIdleConns(cfg.DB.MaxIdleConns)
	sqldb.SetConnMaxIdleTime(cfg.DB.MaxIdleTime)

	return bun.NewDB(sqldb, pgdialect.New()), nil
}

// newAuthula wires the Authula instance: plugins (jwt, bearer, session, email
// via Resend, email & password, magic link, OAuth2 Google, GitHub, Microsoft + OIDC), route
// mappings, and the service hooks that bridge Authula users into the
// application's users table.
func newAuthula(application *app.Application, authulaDB *bun.DB) *authula.Auth {
	cfg := application.Config

	// created tells the OIDC gate whether a callback just created its user.
	created := newCreatedUsers()
	hooks := &authulamodels.CoreServiceHooksConfig{
		Users: &authulamodels.ServiceHooks[authulamodels.User]{},
	}
	hooks.Users.RegisterAfterCreate(syncUserToApp(application))
	hooks.Users.RegisterAfterCreate(created.mark)
	hooks.Users.RegisterAfterUpdate(syncUserToApp(application))

	loggerLevel := "info"
	if cfg.App.Debug {
		loggerLevel = "debug"
	}

	sessionName := config.SessionCookieNameForEnv(cfg.App.Env)

	authConfig := authulaconfig.NewConfig(
		authulaconfig.WithAppName(cfg.App.Name),
		authulaconfig.WithBaseURL(cfg.Auth.BaseURL),
		authulaconfig.WithBasePath(authBasePath),
		authulaconfig.WithSecret(authulaSecret(cfg.App.Secret)),
		authulaconfig.WithDatabase(authulamodels.DatabaseConfig{
			Provider: "postgres",
		}),
		authulaconfig.WithLogger(authulamodels.LoggerConfig{
			Level: loggerLevel,
		}),
		authulaconfig.WithSession(authulamodels.SessionConfig{
			CookieName:         sessionName,
			ExpiresIn:          7 * 24 * time.Hour,
			UpdateAge:          24 * time.Hour,
			Secure:             cfg.App.Env != config.EnvDevelopment,
			HttpOnly:           true,
			SameSite:           "lax",
			AutoCleanup:        true,
			MaxSessionsPerUser: 5,
		}),
		authulaconfig.WithEventBus(authulamodels.EventBusConfig{
			Provider:              events.ProviderGoChannel,
			MaxConcurrentHandlers: 100,
			ContextTimeout:        5 * time.Second,
		}),
		authulaconfig.WithSecurity(authulamodels.SecurityConfig{
			// CORS_ALLOWED_ORIGINS is a comma-separated list; Authula does not
			// split it (unlike Fiber's CORS middleware), and a single joined
			// string never exact-matches a real Origin — which would silently
			// break magic-link/verify redirects on multi-origin deployments.
			TrustedOrigins: splitOrigins(cfg.App.CORSAllowedOrigins),
			TrustedProxies: cfg.App.TrustedProxies,
			CORS: authulamodels.CORSConfig{
				AllowCredentials: true,
				AllowedOrigins:   splitOrigins(cfg.App.CORSAllowedOrigins),
				AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
				AllowedHeaders:   []string{"Origin", "Content-Type", "Accept", "Authorization", "Cookie", "Set-Cookie", middlewares.HeaderTurnstileResponse},
				MaxAge:           time.Hour,
			},
		}),
		authulaconfig.WithRouteMappings(routeMappings()),
		authulaconfig.WithCoreServiceHooks(hooks),
	)

	plugins := []authulamodels.Plugin{
		// JWT mints short-lived access tokens (with refresh tokens) after
		// successful sign-ins; bearer validates those tokens from an
		// Authorization: Bearer header. Session plugin backs OAuth2/OIDC
		// redirect callbacks which the SPA exchanges at POST /v1/auth/token.
		jwtplugin.New(jwtplugintypes.JWTPluginConfig{
			Enabled:          true,
			ExpiresIn:        15 * time.Minute,
			RefreshExpiresIn: sessionRefreshTTL,
		}),
		bearerplugin.New(bearerplugin.BearerPluginConfig{Enabled: true}),
		sessionplugin.New(sessionplugin.SessionPluginConfig{Enabled: true}),
	}
	if cfg.Resend.Enabled() {
		plugins = append(plugins, emailplugin.New(emailplugintypes.EmailPluginConfig{
			Enabled:     true,
			Provider:    emailplugintypes.ProviderResend,
			FromAddress: cfg.Resend.FromEmail,
			Resend:      &emailplugintypes.ResendConfig{ApiKey: cfg.Resend.ApiKey},
		}))
	}
	emailPassword := emailpasswordplugin.New(emailpasswordplugintypes.EmailPasswordPluginConfig{
		Enabled:                  true,
		MinPasswordLength:        8,
		MaxPasswordLength:        128,
		RequireEmailVerification: true,
		AutoSignIn:               true,
		SendEmailOnSignUp:        true,
		SendEmailVerification:    sendVerificationEmail(application),
		SendPasswordResetEmail:   sendPasswordResetEmail(application),
		ServiceHooks:             &emailpasswordplugintypes.EmailPasswordServiceHooksConfig{PasswordReset: &emailpasswordplugintypes.PasswordResetServiceHooksConfig{BeforeRequestPasswordReset: requireOwnPasswordReset}},
	})
	plugins = append(plugins, emailPassword)
	if cfg.Resend.Enabled() {
		plugins = append(plugins, magiclinkplugin.New(magiclinkplugintypes.MagicLinkPluginConfig{
			Enabled:                        true,
			ExpiresIn:                      15 * time.Minute,
			SendMagicLinkVerificationEmail: sendMagicLinkEmail(application),
		}))
	}

	// Redirect sign-ins are opt-in: only providers with credentials (and for
	// OIDC, boot discovery) are enabled.
	providers := oauthProviders(cfg)
	enabled := make([]string, 0, len(providers))
	for name, p := range providers {
		if p.IsEnabled() {
			enabled = append(enabled, name)
		}
	}
	slices.Sort(enabled)
	application.Logger.Info("oauth2 sign-in providers", "enabled", enabled)
	if cfg.Microsoft.ClientID != "" && !cfg.Resend.Enabled() {
		application.Logger.Warn("microsoft sign-in disabled: set RESEND_API_KEY and RESEND_FROM_EMAIL so new users can verify their email")
	}
	plugins = append(plugins, oauth2plugin.New(oauth2plugintypes.OAuth2PluginConfig{
		Enabled:     true,
		AutoCleanup: true,
		Providers:   providers,
	}))

	auth := authula.New(&authula.AuthConfig{
		Config:  authConfig,
		Plugins: plugins,
		DB:      authulaDB,
	})

	issuer, err := newTokenIssuer(auth)
	if err != nil {
		panic(err)
	}
	auth.RegisterRoute(issuer.route())

	if left, err := normalizeEmails(context.Background(), authulaDB); err != nil {
		application.Logger.Error("failed to lowercase stored emails", "error", err)
	} else if left > 0 {
		application.Logger.Warn("users share an email that differs only in case and cannot sign in with it; merge them by hand", "users", left)
	}

	unverified := unverifiedUsers{
		db:        authulaDB,
		hashToken: auth.CoreServices().TokenService.Hash,
		secret:    cfg.App.Secret,
		webURL:    cfg.App.WebURL,
		secure:    cfg.App.Env != config.EnvDevelopment,
	}
	verifiedEmail := verifiedEmailGate{
		claim:           unverified.claim,
		rememberBrowser: unverified.rememberBrowser,
		user: func(ctx context.Context, id string) (*authulamodels.User, error) {
			return auth.CoreServices().UserService.GetByID(ctx, id)
		},
	}
	if cfg.Resend.Enabled() {
		verifiedEmail.sendVerification = func(ctx context.Context, userID string) error {
			signIn := cfg.App.WebURL + "/sign-in"
			return emailPassword.Api.SendEmailVerification(ctx, userID, &signIn)
		}
	}

	// HookBefore Order 5: drop session cookie whenever Bearer is sent.
	// HookBefore Order 5: guard emailed links to users with unverified emails.
	// HookAfter Order 4: settle OAuth sign-ins to users with unverified emails,
	// then Order 5: enforce OIDC auto-provisioning and verified-email rules, both
	// before session cookie (10) and JWT minting (15).
	// HookOnResponse Order 5: rewrite token-issuing responses with expires_in/expires_at.
	auth.RegisterHooks([]authulamodels.Hook{
		{
			Stage:   authulamodels.HookBefore,
			Matcher: ignoreSessionCookie(sessionName),
			Handler: dropSessionCookie(sessionName),
			Order:   5,
		},
		{
			Stage:   authulamodels.HookBefore,
			Matcher: isEmailedLink,
			Handler: unverified.openEmailedLink,
			Order:   5,
		},
		{
			Stage:   authulamodels.HookAfter,
			Matcher: isOAuthSignIn,
			Handler: verifiedEmail.hook,
			Order:   4,
		},
		{
			Stage:   authulamodels.HookAfter,
			Matcher: isOIDCSignIn,
			Handler: oidcGate{
				autoProvision:   cfg.Auth.OIDC.AutoProvision,
				requireVerified: cfg.Auth.OIDC.RequireEmailVerified,
				isNew:           created.take,
				user: func(ctx context.Context, id string) (*authulamodels.User, error) {
					return auth.CoreServices().UserService.GetByID(ctx, id)
				},
				remove: func(ctx context.Context, id uuid.UUID) error {
					if err := auth.CoreServices().UserService.Delete(ctx, id.String()); err != nil {
						return err
					}
					return application.Repositories.User.Delete(ctx, id)
				},
			}.hook,
			Order: 5,
		},
		newTokenResponseExpiryHook(),
	})

	return auth
}

// routeMappings protects Authula's own routes. Auth endpoints that establish
// identity run anonymously (bearer.auth.optional); everything that touches
// an existing account requires a valid bearer token (bearer.auth).
//
// The OAuth2 routes are left out on purpose: with a bearer token Authula would
// attach the provider account to the signed-in user, which the app does not
// offer and which a stranger holding an unverified user could abuse.
//
// Sign-in routes additionally carry jwt.respond_json, which replaces the JSON
// body with the minted token pair ({"access_token","refresh_token",
// "token_type"}) so clients obtain bearer credentials directly.
func routeMappings() []authulamodels.RouteMapping {
	return []authulamodels.RouteMapping{
		{
			Paths:   []string{"GET:/me", "POST:/sign-out"},
			Plugins: []string{"bearer.auth"},
		},
		// Cookie-only: exchanges the session cookie set by an OAuth2/OIDC
		// redirect callback for a bearer JWT pair.
		{
			Paths:   []string{"POST:/token"},
			Plugins: []string{sessionplugin.HookIDSessionAuth.String()},
		},
		{
			Paths: []string{
				"POST:/email-password/sign-in",
				"POST:/email-password/sign-up",
				"POST:/magic-link/exchange",
			},
			Plugins: []string{"bearer.auth.optional", "jwt.respond_json"},
		},
		{
			Paths: []string{
				"GET:/email-password/verify-email",
				// The reset token authorizes this step, including in another browser.
				"POST:/email-password/change-password",
				"POST:/magic-link/sign-in",
				"GET:/magic-link/verify",
			},
			Plugins: []string{"bearer.auth.optional"},
		},
		{
			Paths: []string{
				"POST:/email-password/send-email-verification",
				"POST:/email-password/request-password-reset",
				"POST:/email-password/request-email-change",
			},
			Plugins: []string{"bearer.auth"},
		},
	}
}

type emailTemplateData struct {
	Fullname string
	Link     string
	AppName  string
}

// sendVerificationEmail routes Authula's verification mail through the
// application's Resend account and template. A mail failure is logged, not
// returned: the account is already created at this point and the user can
// request the email again.
func sendVerificationEmail(application *app.Application) func(emailpasswordplugintypes.SendEmailVerificationParams, *authulamodels.RequestContext) error {
	return func(params emailpasswordplugintypes.SendEmailVerificationParams, _ *authulamodels.RequestContext) error {
		if !application.Config.Resend.Enabled() {
			return nil
		}
		if _, err := mailer(application).SendEmail(email.SendEmailParams{
			Subject:      "Verify your email address",
			To:           params.User.Email,
			Data:         emailTemplateData{Fullname: params.User.Name, Link: params.URL, AppName: application.Config.App.Name},
			HtmlTemplate: "templates/emails/registration.html",
		}); err != nil {
			application.Logger.Error("failed to send verification email", "error", err, "email", params.User.Email)
		}
		return nil
	}
}

func sendPasswordResetEmail(application *app.Application) func(emailpasswordplugintypes.SendPasswordResetEmailParams, *authulamodels.RequestContext) error {
	return func(params emailpasswordplugintypes.SendPasswordResetEmailParams, _ *authulamodels.RequestContext) error {
		if !application.Config.Resend.Enabled() {
			return nil
		}
		if _, err := mailer(application).SendEmail(email.SendEmailParams{
			Subject:      "Reset your password",
			To:           params.User.Email,
			Data:         emailTemplateData{Fullname: params.User.Name, Link: application.Config.App.WebURL + "/reset-password#token=" + url.QueryEscape(params.Token), AppName: application.Config.App.Name},
			HtmlTemplate: "templates/emails/password-reset.html",
		}); err != nil {
			application.Logger.Error("failed to send password reset email", "error", err, "email", params.User.Email)
		}
		return nil
	}
}

func sendMagicLinkEmail(application *app.Application) func(magiclinkplugintypes.SendMagicLinkVerificationEmailParams, *authulamodels.RequestContext) error {
	return func(params magiclinkplugintypes.SendMagicLinkVerificationEmailParams, _ *authulamodels.RequestContext) error {
		if _, err := mailer(application).SendEmail(email.SendEmailParams{
			Subject:      "Your sign-in link",
			To:           params.Email,
			Data:         emailTemplateData{Fullname: "there", Link: params.URL, AppName: application.Config.App.Name},
			HtmlTemplate: "templates/emails/magic-link.html",
		}); err != nil {
			application.Logger.Error("failed to send magic link email", "error", err, "email", params.Email)
		}
		return nil
	}
}

// syncUserToApp mirrors an Authula user into the application's users table.
// The upsert makes it idempotent and self-heals rows that predate the hook.
// A failure is logged, not returned: the account already exists in Authula,
// and aborting the auth flow over a mirror write would break sign-up.
func syncUserToApp(application *app.Application) authulamodels.ServiceHook[authulamodels.User] {
	return func(user *authulamodels.User) error {
		first, last := splitName(user.Name)

		if err := application.Repositories.User.Upsert(context.Background(), appmodels.User{
			ID:        uuid.MustParse(user.ID),
			Email:     user.Email,
			FirstName: first,
			LastName:  last,
			Image:     user.Image,
			// The mirror role is insert-only ("user"); privileged roles are
			// set exclusively by the super-user seeder. Authula metadata is
			// client-writable at sign-up, so deriving a role from it would
			// let a new account mint itself a "super_user" marker on every login.
			Role: appmodels.UserRoleUser,
		}); err != nil {
			application.Logger.Error("failed to sync authula user into application users table", "error", err, "user_id", user.ID)
		}

		return nil
	}
}

// splitOrigins splits a comma-separated origin list into exact origins.
func splitOrigins(raw string) []string {
	parts := strings.Split(raw, ",")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		if part = strings.TrimSpace(part); part != "" {
			out = append(out, part)
		}
	}
	return out
}

// splitName splits Authula's single display name into the application's
// first/last name columns.
func splitName(name string) (string, *string) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "User", nil
	}

	first, last, found := strings.Cut(name, " ")
	if !found || strings.TrimSpace(last) == "" {
		return first, nil
	}

	return first, lib.StringPtr(strings.TrimSpace(last))
}

// mailer sends Authula's verification, reset and magic-link mail through the
// application's Resend account.
func mailer(application *app.Application) email.Service {
	cfg := application.Config
	return email.Service{AppName: cfg.App.Name, APIKey: cfg.Resend.ApiKey, FromEmail: cfg.Resend.FromEmail}
}

// Authula checks this before issuing a token and gives the same response
// for a rejected request as for an unknown address.
func requireOwnPasswordReset(ctx context.Context, user *authulamodels.User) error {
	actor, ok := authulamodels.GetActorFromContext(ctx)
	if !ok || actor == nil || actor.Type != authulamodels.ActorUser || actor.ID == "" || user == nil || user.ID != actor.ID {
		return errors.New("password reset requires the current user")
	}
	return nil
}
