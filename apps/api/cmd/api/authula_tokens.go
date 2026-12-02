package main

import (
	"errors"
	"net/http"
	"strings"
	"time"

	authula "github.com/Authula/authula"
	authulamodels "github.com/Authula/authula/models"
	jwtrepositories "github.com/Authula/authula/plugins/jwt/repositories"
	jwtservices "github.com/Authula/authula/plugins/jwt/services"
	jwtplugintypes "github.com/Authula/authula/plugins/jwt/types"
	"github.com/google/uuid"
)

const sessionRefreshTTL = 7 * 24 * time.Hour

// ignoreSessionCookie drops the Authula session cookie from a request that
// carries a Bearer token, so Authula's routes (/me, /sign-out, …) answer for
// the bearer token only. POST /token keeps it — trading the session cookie
// set by a redirect sign-in (Google/OIDC) for a JWT pair is its whole job.
func ignoreSessionCookie(cookieName string) func(*authulamodels.RequestContext) bool {
	return func(reqCtx *authulamodels.RequestContext) bool {
		r := reqCtx.Request
		if bearerToken(r.Header.Get("Authorization")) == "" ||
			(r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, authBasePath+"/token")) {
			return false
		}
		_, err := r.Cookie(cookieName)
		return err == nil
	}
}

func dropSessionCookie(cookieName string) func(*authulamodels.RequestContext) error {
	return func(reqCtx *authulamodels.RequestContext) error {
		r := reqCtx.Request
		cookies := r.Cookies()
		r.Header.Del("Cookie")
		for _, c := range cookies {
			if c.Name != cookieName {
				r.AddCookie(c)
			}
		}
		return nil
	}
}

func bearerToken(header string) string {
	scheme, token, _ := strings.Cut(header, " ")
	if !strings.EqualFold(scheme, "Bearer") {
		return ""
	}
	return strings.TrimSpace(token)
}

// tokenIssuer mints a JWT pair for a caller authenticated via an Authula
// session cookie (after an OAuth2/OIDC redirect sign-in).
type tokenIssuer struct {
	tokens        jwtservices.TokenService
	refreshTokens jwtservices.RefreshTokenRepository
}

func newTokenIssuer(auth *authula.Auth) (tokenIssuer, error) {
	tokens, ok := auth.ServiceRegistry.Get(authulamodels.ServiceJWT.String()).(jwtservices.TokenService)
	if !ok {
		return tokenIssuer{}, errors.New("jwt plugin is not enabled")
	}
	return tokenIssuer{
		tokens:        tokens,
		refreshTokens: jwtrepositories.NewRefreshTokenRepository(auth.DB()),
	}, nil
}

func (i tokenIssuer) issue(reqCtx *authulamodels.RequestContext) error {
	sessionID, _ := reqCtx.Values[authulamodels.ContextSessionID.String()].(string)
	if reqCtx.Actor == nil || reqCtx.Actor.Type != authulamodels.ActorUser || sessionID == "" {
		return nil
	}

	ctx := reqCtx.Request.Context()
	pair, err := i.tokens.GenerateUserToken(ctx, reqCtx.Actor.ID, sessionID, nil)
	if err != nil {
		return err
	}
	if err := i.refreshTokens.StoreRefreshToken(ctx, &jwtplugintypes.RefreshToken{
		ID:        uuid.NewString(),
		SessionID: sessionID,
		TokenHash: jwtservices.HashRefreshToken(pair.RefreshToken),
		ExpiresAt: time.Now().Add(sessionRefreshTTL),
		CreatedAt: time.Now(),
	}); err != nil {
		return err
	}

	reqCtx.Values[jwtplugintypes.JWTTokenTypeAccess.String()] = pair.AccessToken
	reqCtx.Values[jwtplugintypes.JWTTokenTypeRefresh.String()] = pair.RefreshToken
	return nil
}

// route registers POST /v1/auth/token: exchanges the session cookie set by a
// redirect OAuth2/OIDC sign-in for a bearer JWT pair.
func (i tokenIssuer) route() authulamodels.Route {
	return authulamodels.Route{
		Method: http.MethodPost,
		Path:   "/token",
		Handler: http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
			reqCtx, _ := authulamodels.GetRequestContext(r.Context())
			if err := i.issue(reqCtx); err != nil {
				reqCtx.SetJSONResponse(http.StatusInternalServerError, map[string]any{"message": "failed to issue tokens"})
				return
			}
			// newTokenResponseExpiryHook fills the response body with the token
			// pair and expires_in/expires_at claims.
			reqCtx.SetJSONResponse(http.StatusOK, map[string]any{})
		}),
	}
}
