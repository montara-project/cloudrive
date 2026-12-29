package main

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"net/http"
	"strings"

	"cloudrive/api/internal/config"

	authulamodels "github.com/Authula/authula/models"
	oauth2plugintypes "github.com/Authula/authula/plugins/oauth2/types"
	authulautil "github.com/Authula/authula/util"
	"github.com/gofiber/fiber/v3"
)

const oauthCallbackPath = "/oauth2/callback/"

// authulaSecret derives the 32-byte base64 key Authula requires from
// APP_SECRET. Authula hashed the secret itself before v1.50, so the same
// SHA-256 keeps the JWT signing keys already stored in the database readable
// and accepts an APP_SECRET of any format.
func authulaSecret(appSecret string) string {
	key := sha256.Sum256([]byte(appSecret))
	return base64.StdEncoding.EncodeToString(key[:])
}

// oauthProviders is the single source for which redirect sign-ins this server
// offers: Authula registers the enabled ones and /v1/auth/providers reports
// them to the login page.
//
// Authula also picks up its built-in providers straight from the environment,
// and DROPBOX_CLIENT_ID belongs to the storage connector here, so every
// built-in one is listed and stays disabled unless it is turned on below.
func oauthProviders(cfg config.Config) map[string]oauth2plugintypes.ProviderConfig {
	providers := map[string]oauth2plugintypes.ProviderConfig{}
	for _, name := range []string{"discord", "dropbox", "github", "google", "microsoft", "notion"} {
		providers[name] = oauth2plugintypes.ProviderConfig{Enabled: new(false)}
	}

	add := func(name string, p oauth2plugintypes.ProviderConfig) {
		if p.RedirectURL == "" {
			p.RedirectURL = cfg.Auth.BaseURL + authBasePath + oauthCallbackPath + name
		}
		// Authula refuses to boot on a callback it rejects, such as plain http
		// outside localhost; leave that provider off instead.
		if p.ClientID == "" || p.ClientSecret == "" || authulautil.ValidateRedirectURL(p.RedirectURL) != nil {
			return
		}
		p.Enabled = new(true)
		providers[name] = p
	}

	add("google", oauth2plugintypes.ProviderConfig{
		ClientID:     cfg.Google.ClientID,
		ClientSecret: cfg.Google.ClientSecret,
		Scopes:       []string{"openid", "email", "profile"},
	})
	add("github", oauth2plugintypes.ProviderConfig{
		ClientID:     cfg.GitHub.ClientID,
		ClientSecret: cfg.GitHub.ClientSecret,
	})
	// A new Microsoft user has to confirm the address first (see
	// verifiedEmailGate), which needs outgoing mail.
	if cfg.Resend.Enabled() {
		add("microsoft", oauth2plugintypes.ProviderConfig{
			ClientID:     cfg.Microsoft.ClientID,
			ClientSecret: cfg.Microsoft.ClientSecret,
			TenantID:     &cfg.Microsoft.Tenant,
			Scopes:       []string{"openid", "email", "profile", "User.Read"},
		})
	}
	if cfg.Auth.OIDC.Enabled() {
		add(oidcProvider, oauth2plugintypes.ProviderConfig{
			ClientID:           cfg.Auth.OIDC.ClientID,
			ClientSecret:       cfg.Auth.OIDC.ClientSecret,
			RedirectURL:        oidcRedirectURL(cfg),
			AuthURL:            cfg.Auth.OIDC.AuthURL,
			TokenURL:           cfg.Auth.OIDC.TokenURL,
			UserInfoURL:        cfg.Auth.OIDC.UserInfoURL,
			EmailVerifiedField: "email_verified",
			Scopes:             []string{"openid", "email", "profile"},
		})
	}

	return providers
}

// oauthSignInProvider returns the provider of a successful OAuth callback, or
// "" for any other request.
func oauthSignInProvider(reqCtx *authulamodels.RequestContext) string {
	ok, _ := reqCtx.Values[authulamodels.ContextAuthSuccess.String()].(bool)
	_, provider, found := strings.Cut(reqCtx.Path, oauthCallbackPath)
	if !ok || !found || reqCtx.Actor == nil || reqCtx.Actor.Type != authulamodels.ActorUser {
		return ""
	}
	return provider
}

func isOAuthSignIn(reqCtx *authulamodels.RequestContext) bool {
	return oauthSignInProvider(reqCtx) != ""
}

// verifiedEmailGate runs after every OAuth sign-in and refuses a GitHub or
// Microsoft one until the user has confirmed their email address. A Microsoft
// Entra admin can put any address on an account, so without it anyone could
// sign in as an address they do not own.
type verifiedEmailGate struct {
	user func(ctx context.Context, id string) (*authulamodels.User, error)
	// claim is unverifiedUsers.claim.
	claim func(ctx context.Context, userID, provider, sessionID string) (bool, error)
	// sendVerification is nil when the server cannot send mail.
	sendVerification func(ctx context.Context, userID string) error
	rememberBrowser  func(w http.ResponseWriter, userID string)
}

func (g verifiedEmailGate) hook(reqCtx *authulamodels.RequestContext) error {
	ctx := reqCtx.Request.Context()
	provider := oauthSignInProvider(reqCtx)
	u, err := g.user(ctx, reqCtx.Actor.ID)
	if err != nil || u == nil {
		refuseSignIn(reqCtx, "no-access")
		return err
	}
	if u.EmailVerified {
		return nil
	}
	sessionID, _ := reqCtx.Values[authulamodels.ContextSessionID.String()].(string)
	claimed, err := g.claim(ctx, u.ID, provider, sessionID)
	if err != nil {
		refuseSignIn(reqCtx, "no-access")
		return err
	}
	if claimed {
		return nil
	}
	if provider != "github" && provider != "microsoft" {
		return nil
	}
	if g.sendVerification == nil {
		refuseSignIn(reqCtx, "no-access")
		return nil
	}
	if err := g.sendVerification(ctx, u.ID); err != nil {
		refuseSignIn(reqCtx, "no-access")
		return err
	}
	g.rememberBrowser(reqCtx.ResponseWriter, u.ID)
	refuseSignIn(reqCtx, "verify-email")
	return nil
}

// redirectFailedCallback sends a browser whose OAuth callback failed back to
// the web app. Authula answers those with a JSON error, which the user would
// otherwise see as a bare page on the API's origin.
func redirectFailedCallback(webURL string) fiber.Handler {
	return func(c fiber.Ctx) error {
		err := c.Next()
		status := c.Response().StatusCode()
		if err != nil || status < http.StatusBadRequest || c.Method() != fiber.MethodGet ||
			!strings.HasPrefix(c.Path(), authBasePath+oauthCallbackPath) {
			return err
		}
		code := "failed"
		// Authula reports an address that already belongs to another account
		// as 409 or 422.
		if status == http.StatusConflict || status == http.StatusUnprocessableEntity {
			code = "rejected"
		}
		c.Response().ResetBody()
		return c.Redirect().Status(fiber.StatusFound).To(webURL + "/auth/callback?error=" + code)
	}
}
