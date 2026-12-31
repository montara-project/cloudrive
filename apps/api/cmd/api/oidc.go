package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	authulamodels "github.com/Authula/authula/models"
	"github.com/google/uuid"

	"cloudrive/api/internal/config"
)

// oidcProvider is the Authula provider name for generic OIDC single sign-on;
// its callback path is what the gate hook matches.
const oidcProvider = "oidc"

// oidcCallbackPath is the OAuth callback that finishes an OIDC sign-in
// (relative to authBasePath).
const oidcCallbackPath = oauthCallbackPath + oidcProvider

// oidcRedirectURL is the callback registered at the provider:
// OIDC_REDIRECT_URL when set (behind a proxy that rewrites the host), else
// derived from the API's public AUTH_BASE_URL.
func oidcRedirectURL(cfg config.Config) string {
	if cfg.Auth.OIDC.RedirectURL != "" {
		return cfg.Auth.OIDC.RedirectURL
	}
	return cfg.Auth.BaseURL + authBasePath + oidcCallbackPath
}

// oidcDiscovery is the subset of /.well-known/openid-configuration that
// Authula's generic OAuth2 provider needs.
type oidcDiscovery struct {
	Issuer                string `json:"issuer"`
	AuthorizationEndpoint string `json:"authorization_endpoint"`
	TokenEndpoint         string `json:"token_endpoint"`
	UserinfoEndpoint      string `json:"userinfo_endpoint"`
}

// discoverOIDC reads the issuer's discovery document. The document must name
// the same issuer it was fetched from (OIDC Discovery §4.3), so a typo or a
// hijacked host cannot hand out someone else's endpoints.
func discoverOIDC(ctx context.Context, client *http.Client, issuer string) (oidcDiscovery, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, issuer+"/.well-known/openid-configuration", nil)
	if err != nil {
		return oidcDiscovery{}, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return oidcDiscovery{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return oidcDiscovery{}, fmt.Errorf("discovery answered %d", resp.StatusCode)
	}
	var d oidcDiscovery
	if err := json.NewDecoder(resp.Body).Decode(&d); err != nil {
		return oidcDiscovery{}, fmt.Errorf("decode discovery: %w", err)
	}
	if strings.TrimSuffix(d.Issuer, "/") != issuer {
		return oidcDiscovery{}, fmt.Errorf("discovery names issuer %q, want %q", d.Issuer, issuer)
	}
	if d.AuthorizationEndpoint == "" || d.TokenEndpoint == "" || d.UserinfoEndpoint == "" {
		return oidcDiscovery{}, fmt.Errorf("discovery lacks the authorization, token or userinfo endpoint")
	}
	return d, nil
}

// resolveOIDC fills the OIDC endpoints from the issuer's discovery document.
// A provider that cannot be reached disables OIDC sign-in instead of failing
// the boot: the API keeps serving and the OIDC button stays hidden until a
// restart finds the provider again.
func resolveOIDC(cfg *config.Config, logger *slog.Logger) {
	if !cfg.Auth.OIDC.Enabled() {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	d, err := discoverOIDC(ctx, http.DefaultClient, cfg.Auth.OIDC.Issuer)
	if err != nil {
		logger.Error("oidc sign-in disabled: discovery failed", "issuer", cfg.Auth.OIDC.Issuer, "error", err)
		cfg.Auth.OIDC.DiscoveryFailed = true
		return
	}
	cfg.Auth.OIDC.AuthURL = d.AuthorizationEndpoint
	cfg.Auth.OIDC.TokenURL = d.TokenEndpoint
	cfg.Auth.OIDC.UserInfoURL = d.UserinfoEndpoint
}

// isOIDCSignIn matches a successful OIDC callback request.
func isOIDCSignIn(reqCtx *authulamodels.RequestContext) bool {
	ok, _ := reqCtx.Values[authulamodels.ContextAuthSuccess.String()].(bool)
	return ok && reqCtx.Actor != nil && reqCtx.Actor.Type == authulamodels.ActorUser &&
		strings.HasSuffix(reqCtx.Path, oidcCallbackPath)
}

// createdUsers remembers users Authula created in the last minute so the OIDC
// gate can distinguish a first sign-in from a returning or email-linked one.
type createdUsers struct {
	mu  sync.Mutex
	ids map[string]time.Time
}

const createdTTL = time.Minute

func newCreatedUsers() *createdUsers { return &createdUsers{ids: map[string]time.Time{}} }

func (c *createdUsers) mark(u *authulamodels.User) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	now := time.Now()
	for id, at := range c.ids {
		if now.Sub(at) > createdTTL {
			delete(c.ids, id)
		}
	}
	c.ids[u.ID] = now
	return nil
}

func (c *createdUsers) take(id string) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	at, ok := c.ids[id]
	delete(c.ids, id)
	return ok && time.Since(at) <= createdTTL
}

// oidcGate enforces auto-provisioning and verified-email requirements on OIDC
// callbacks before Authula issues a session cookie or JWT:
//   - a newly created user is kept only when autoProvision is enabled AND
//     (email is verified OR !requireVerified). Otherwise the newly created user
//     is deleted and the sign-in is refused before any session/token is minted;
//   - a returning or email-linked user is refused when requireVerified is true
//     and the provider did not mark their email verified.
//
// Users keep their existing/default role ("user" on creation, "admin" if
// previously promoted via SUPER_USER).
type oidcGate struct {
	autoProvision   bool
	requireVerified bool
	isNew           func(id string) bool
	user            func(ctx context.Context, id string) (*authulamodels.User, error)
	remove          func(ctx context.Context, id uuid.UUID) error
}

func (g oidcGate) hook(reqCtx *authulamodels.RequestContext) error {
	ctx := reqCtx.Request.Context()
	id, err := uuid.Parse(reqCtx.Actor.ID)
	if err != nil {
		refuseSignIn(reqCtx, "no-access")
		return err
	}
	u, err := g.user(ctx, reqCtx.Actor.ID)
	if err != nil {
		refuseSignIn(reqCtx, "no-access")
		return err
	}
	verified := u != nil && u.EmailVerified

	if g.isNew(reqCtx.Actor.ID) {
		if !g.autoProvision || (g.requireVerified && !verified) {
			// Refuse first: Authula logs a hook error and carries on.
			refuseSignIn(reqCtx, "no-access")
			return g.remove(ctx, id)
		}
		return nil
	}
	if g.requireVerified && !verified {
		refuseSignIn(reqCtx, "no-access")
		return nil
	}
	return nil
}

// refuseSignIn ends an OAuth callback without a session: back to the app's
// redirect target with the error code, or a 403 when there is none.
// Handled stops the remaining hooks so no cookie or token is issued.
func refuseSignIn(reqCtx *authulamodels.RequestContext, code string) {
	delete(reqCtx.Values, authulamodels.ContextAuthSuccess.String())
	delete(reqCtx.Values, authulamodels.ContextSessionToken.String())
	if target, err := url.Parse(reqCtx.RedirectURL); err == nil && reqCtx.RedirectURL != "" {
		q := target.Query()
		q.Set("error", code)
		target.RawQuery = q.Encode()
		reqCtx.RedirectURL = target.String()
		reqCtx.ResponseStatus = http.StatusFound
	} else {
		reqCtx.SetJSONResponse(http.StatusForbidden, map[string]any{"message": "this account is not allowed to sign in"})
	}
	reqCtx.Handled = true
}
