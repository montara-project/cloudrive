package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"strings"
	"time"

	authulamodels "github.com/Authula/authula/models"
	"github.com/uptrace/bun"
)

// Anyone can create a user with someone else's email address: with a password,
// or with a Microsoft account whose address an Entra admin made up. Nothing
// attached to such a user may survive the moment the real owner proves the
// address, or the stranger would share the owner's account.

// verifyBrowserCookie marks the browser that started a GitHub or Microsoft
// sign-in, so the emailed link only works there.
const (
	verifyBrowserCookie = "authula_verify_browser"
	verifyBrowserTTL    = 24 * time.Hour
)

type unverifiedUsers struct {
	db *bun.DB
	// hashToken hashes an emailed token the way Authula stores it.
	hashToken func(token string) string
	secret    string
	webURL    string
	secure    bool
}

// claim runs after an OAuth sign-in to a user whose email is not verified.
// Authula attaches a provider account to an existing user only when the provider
// has verified the address. So an account that joined after another one proves
// it: claim verifies the user, removes every other account and session, and
// reports true. The user's first account proves nothing.
func (s unverifiedUsers) claim(ctx context.Context, userID, provider, sessionID string) (bool, error) {
	claimed := false
	err := s.db.RunInTx(ctx, nil, func(ctx context.Context, tx bun.Tx) error {
		// The account used last is the one that just signed in.
		var accountIDs []string
		if err := tx.NewRaw(`SELECT id FROM (
				SELECT id, created_at FROM accounts
				WHERE user_id = ? AND provider_id = ? ORDER BY updated_at DESC LIMIT 1
			) used WHERE EXISTS (
				SELECT 1 FROM accounts o WHERE o.user_id = ? AND o.created_at < used.created_at
			)`, userID, provider, userID).Scan(ctx, &accountIDs); err != nil {
			return err
		}
		if len(accountIDs) == 0 {
			return nil
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM accounts WHERE user_id = ? AND id <> ?`, userID, accountIDs[0]); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id = ? AND id <> ?`, userID, sessionID); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `UPDATE users SET email_verified = true WHERE id = ?`, userID); err != nil {
			return err
		}
		claimed = true
		return nil
	})
	return claimed && err == nil, err
}

// reset removes the accounts and sessions of the unverified user a magic link
// token belongs to. Opening the link proves the address.
func (s unverifiedUsers) reset(ctx context.Context, token string) error {
	return s.db.RunInTx(ctx, nil, func(ctx context.Context, tx bun.Tx) error {
		const owner = `(SELECT u.id FROM users u JOIN verifications v ON v.user_id = u.id
			WHERE v.token = ? AND v.type = ? AND u.email_verified IS NOT TRUE)`
		hash, kind := s.hashToken(token), string(authulamodels.TypeMagicLinkSignInRequest)
		if _, err := tx.ExecContext(ctx, `DELETE FROM accounts WHERE provider_id <> ? AND user_id = `+owner,
			authulamodels.AuthProviderMagicLink.String(), hash, kind); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id = `+owner, hash, kind)
		return err
	})
}

// browserBoundUser returns the user a verification token belongs to when that
// user is unverified and has a GitHub or Microsoft account, or "".
func (s unverifiedUsers) browserBoundUser(ctx context.Context, token string) (string, error) {
	var ids []string
	err := s.db.NewRaw(`SELECT u.id FROM users u JOIN verifications v ON v.user_id = u.id
		WHERE v.token = ? AND v.type = ? AND u.email_verified IS NOT TRUE AND EXISTS (
			SELECT 1 FROM accounts a WHERE a.user_id = u.id AND a.provider_id IN ('github', 'microsoft'))`,
		s.hashToken(token), string(authulamodels.TypeEmailVerification)).Scan(ctx, &ids)
	if err != nil || len(ids) == 0 {
		return "", err
	}
	return ids[0], nil
}

func (s unverifiedUsers) browserProof(userID string) string {
	mac := hmac.New(sha256.New, []byte(s.secret))
	mac.Write([]byte("verify-browser:" + userID))
	return hex.EncodeToString(mac.Sum(nil))
}

func (s unverifiedUsers) rememberBrowser(w http.ResponseWriter, userID string) {
	http.SetCookie(w, &http.Cookie{
		Name:     verifyBrowserCookie,
		Value:    s.browserProof(userID),
		Path:     authBasePath,
		MaxAge:   int(verifyBrowserTTL.Seconds()),
		HttpOnly: true,
		Secure:   s.secure,
		// Lax: the link is opened from a mail client.
		SameSite: http.SameSiteLaxMode,
	})
}

func isEmailedLink(reqCtx *authulamodels.RequestContext) bool {
	return reqCtx.Request.Method == http.MethodGet &&
		(strings.HasSuffix(reqCtx.Path, "/magic-link/verify") ||
			strings.HasSuffix(reqCtx.Path, "/email-password/verify-email"))
}

// openEmailedLink runs before Authula handles a magic or verification link.
// Authula logs a hook error and carries on, so failures end the request here.
func (s unverifiedUsers) openEmailedLink(reqCtx *authulamodels.RequestContext) error {
	ctx := reqCtx.Request.Context()
	token := reqCtx.Request.URL.Query().Get("token")
	if strings.HasSuffix(reqCtx.Path, "/magic-link/verify") {
		if err := s.reset(ctx, token); err != nil {
			s.stop(reqCtx, "failed")
			return err
		}
		return nil
	}

	userID, err := s.browserBoundUser(ctx, token)
	if err != nil {
		s.stop(reqCtx, "failed")
		return err
	}
	if userID == "" {
		return nil
	}
	// A verification link is a plain GET, so mail scanners open it too.
	cookie, err := reqCtx.Request.Cookie(verifyBrowserCookie)
	if err != nil || !hmac.Equal([]byte(cookie.Value), []byte(s.browserProof(userID))) {
		s.stop(reqCtx, "verify-browser")
	}
	return nil
}

func (s unverifiedUsers) stop(reqCtx *authulamodels.RequestContext, code string) {
	reqCtx.RedirectURL = s.webURL + "/auth/callback?error=" + code
	reqCtx.ResponseStatus = http.StatusFound
	reqCtx.Handled = true
}

// normalizeEmails lowercases emails stored before Authula v1.52, which looks
// them up in lowercase only. It returns how many it left alone because another
// user has the same address in a different case.
func normalizeEmails(ctx context.Context, db *bun.DB) (int, error) {
	if _, err := db.ExecContext(ctx, `UPDATE users u SET email = lower(email) WHERE email <> lower(email)
		AND NOT EXISTS (SELECT 1 FROM users o WHERE lower(o.email) = lower(u.email) AND o.id <> u.id)`); err != nil {
		return 0, err
	}
	if _, err := db.ExecContext(ctx, `UPDATE accounts a SET account_id = lower(account_id)
		WHERE provider_id IN ('email', ?) AND account_id <> lower(account_id)
		AND NOT EXISTS (SELECT 1 FROM accounts o WHERE o.provider_id = a.provider_id
			AND lower(o.account_id) = lower(a.account_id) AND o.id <> a.id)`,
		authulamodels.AuthProviderMagicLink.String()); err != nil {
		return 0, err
	}
	var left int
	err := db.NewRaw(`SELECT count(*) FROM users WHERE email <> lower(email)`).Scan(ctx, &left)
	return left, err
}
