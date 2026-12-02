package middlewares

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"cloudrive/api/internal/lib/apperr"

	"github.com/gofiber/fiber/v3"
)

// Cloudflare Turnstile: the widget token rides the canonical header so the
// JSON body stays Authula's own; siteverify runs before the auth adapter.
// Exported because CORS layers must allow it on preflights.
const HeaderTurnstileResponse = "cf-turnstile-response"

const siteverifyURL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"

// turnstilePaths maps a gated endpoint to the action its widget declares.
// Only the spam-capable sign-in endpoints are listed: magic-link mails an
// email and auto-signs-up, email-password takes guesses and reset mails.
// Token-consuming endpoints (verify, exchange, refresh) need nothing — a bot
// cannot mint the link or session tokens they redeem.
var turnstilePaths = map[string]string{
	"POST:/v1/auth/magic-link/sign-in":                    "magic_link",
	"POST:/v1/auth/email-password/sign-in":                "sign_in",
	"POST:/v1/auth/email-password/sign-up":                "sign_up",
	"POST:/v1/auth/email-password/request-password-reset": "password_reset",
}

// errTurnstileFailed is the 403 every refused check answers.
var errTurnstileFailed = apperr.New(apperr.KindForbidden, "Verification failed. Reload the page and try again.")

// turnstileVerifier is the siteverify call; stubbed in tests.
var turnstileVerifier = siteverify

type siteverifyResult struct {
	Success    bool     `json:"success"`
	Action     string   `json:"action"`
	Hostname   string   `json:"hostname"`
	ErrorCodes []string `json:"error-codes"`
}

// siteverify redeems the token once; transport failures fail closed.
func siteverify(ctx context.Context, secret, token, remoteIP string) (siteverifyResult, error) {
	form := url.Values{
		"secret":   {secret},
		"response": {token},
		"remoteip": {remoteIP},
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, siteverifyURL, bytes.NewBufferString(form.Encode()))
	if err != nil {
		return siteverifyResult{}, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return siteverifyResult{}, err
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return siteverifyResult{}, err
	}
	var out siteverifyResult
	if err := json.Unmarshal(body, &out); err != nil {
		return siteverifyResult{}, err
	}
	return out, nil
}

// Turnstile returns middleware that gates the endpoints in turnstilePaths on
// a canonical siteverify check: success === true, the surface's action, and a
// hostname in allowed. on=false or an empty secret turns the check off
// entirely — the feature flag lets ops bypass a bad widget without undeploying
// the secret.
func Turnstile(on bool, secret string, allowed []string) fiber.Handler {
	return func(c fiber.Ctx) error {
		if !on || secret == "" {
			return c.Next()
		}
		action, gated := turnstilePaths[c.Method()+":"+c.Path()]
		if !gated {
			return c.Next()
		}

		token := strings.TrimSpace(c.Get(HeaderTurnstileResponse))
		if token == "" || len(token) > 2048 || len(allowed) == 0 {
			slog.Warn("turnstile refused", "path", c.Path(), "reason", "missing token or no TURNSTILE_HOSTNAMES",
				"has_token", token != "", "hostnames", len(allowed))
			return errTurnstileFailed
		}

		result, err := turnstileVerifier(c.Context(), secret, token, c.IP())
		if err != nil {
			slog.Warn("turnstile siteverify unreachable", "path", c.Path(), "error", err)
			return fiber.ErrServiceUnavailable
		}
		if !result.Success || result.Action != action || !slices.Contains(allowed, result.Hostname) {
			slog.Warn("turnstile refused", "path", c.Path(), "success", result.Success,
				"action", result.Action, "want_action", action, "hostname", result.Hostname,
				"allowed", allowed, "error_codes", result.ErrorCodes)
			return errTurnstileFailed
		}
		return c.Next()
	}
}
