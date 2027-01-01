package handlers

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"net/url"
	"strconv"
	"strings"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const (
	mediaURLTTL   = 15 * time.Minute
	mediaURLParam = "media_token"
)

type mediaURLToken struct{}

// MaskMediaToken takes the token out of the URL, so it must run before
// anything that records requests (Sentry, the access log).
func MaskMediaToken(c fiber.Ctx) error {
	args := c.Request().URI().QueryArgs()
	if args.Has(mediaURLParam) {
		c.Locals(mediaURLToken{}, string(args.Peek(mediaURLParam)))
		args.Del(mediaURLParam)
		path, _, _ := strings.Cut(c.OriginalURL(), "?")
		c.Request().SetRequestURI(path + "?" + args.String())
	}
	return c.Next()
}

// mediaURLMAC covers the user, the expiry, the route and every query value.
func mediaURLMAC(secret, user, expires, path string, query url.Values) string {
	m := hmac.New(sha256.New, []byte(secret))
	m.Write([]byte(strings.Join([]string{"media-url.v1", user, expires, path, query.Encode()}, "\n")))
	return base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

func signMediaURL(secret string, user uuid.UUID, path string, query url.Values, now time.Time) string {
	return signMediaURLUntil(secret, user, path, query, now.Add(mediaURLTTL))
}

func signMediaURLUntil(secret string, user uuid.UUID, path string, query url.Values, until time.Time) string {
	expires := strconv.FormatInt(until.Unix(), 10)
	token := user.String() + "." + expires + "." + mediaURLMAC(secret, user.String(), expires, path, query)
	return path + "?" + query.Encode() + "&" + mediaURLParam + "=" + token
}

func verifyMediaURL(secret, token, path, rawQuery string, now time.Time) (uuid.UUID, bool) {
	parts := strings.Split(token, ".")
	query, err := url.ParseQuery(rawQuery)
	if secret == "" || len(parts) != 3 || err != nil ||
		!hmac.Equal([]byte(parts[2]), []byte(mediaURLMAC(secret, parts[0], parts[1], path, query))) {
		return uuid.Nil, false
	}
	expires, err := strconv.ParseInt(parts[1], 10, 64)
	if err != nil || now.Unix() >= expires {
		return uuid.Nil, false
	}
	user, err := uuid.Parse(parts[0])
	return user, err == nil
}

// MediaAuthorization stands in for the bearer middleware on signed routes.
// The handler behind it still checks the user's current access.
func MediaAuthorization(secret string) fiber.Handler {
	return func(c fiber.Ctx) error {
		c.Set(fiber.HeaderCacheControl, "private, no-store")
		token, _ := c.Locals(mediaURLToken{}).(string)
		user, ok := verifyMediaURL(secret, token, c.Path(), string(c.Request().URI().QueryString()), time.Now())
		if !ok {
			return apperr.New(apperr.KindUnauthorized, "Preview link is invalid or expired")
		}
		lib.ContextSetUID(c, user)
		// Helmet's same-origin default blocks <video> when the API has its own origin.
		c.Set("Cross-Origin-Resource-Policy", "cross-origin")
		return c.Next()
	}
}

func sendMediaURL(c fiber.Ctx, secret string, user uuid.UUID, path string, query url.Values) error {
	c.Set(fiber.HeaderCacheControl, "private, no-store")
	return dtos.OK(c, fiber.Map{
		"url":        signMediaURL(secret, user, path, query, time.Now()),
		"expires_in": int(mediaURLTTL.Seconds()),
	})
}

// DriveMediaURL signs one media file for the member asking for it.
func (h *s3GatewayHandler) DriveMediaURL(c fiber.Ctx) error {
	user, err := currentUser(c)
	if err != nil {
		return err
	}
	ws, err := pathID(c, "wsId", "Invalid workspace id")
	if err != nil {
		return err
	}
	accountID, err := pathID(c, "accountId", "Invalid account id")
	if err != nil {
		return err
	}
	workspace, err := h.app.Repositories.Workspace.Get(c.Context(), ws)
	if err != nil {
		return err
	}
	if _, err = requireOrgMember(c.Context(), h.app, workspace.OrganizationID, user); err != nil {
		return err
	}
	key := c.Query("key")
	if !validDrivePath(key) || !mediaExtension(key) {
		return driveError(connectors.ErrInvalidPath)
	}
	return sendMediaURL(c, h.app.Config.App.Secret, user, "/v1/workspaces/"+ws.String()+"/drive/"+accountID.String()+"/media", url.Values{
		"key": {key}, "id": {c.Query("id")}, "read_path": {c.Query("read_path")}, "preview": {"true"}, "stream": {"true"},
	})
}

// MediaURL signs one pool file; the stream itself re-verifies the pool scope.
func (h *poolMediaHandler) MediaURL(c fiber.Ctx) error {
	ws, user, poolID, err := h.pools.poolScope(c)
	if err != nil {
		return err
	}
	fileID, err := parsePoolItemID(c.Params("fileId"), "file id")
	if err != nil {
		return err
	}
	return sendMediaURL(c, h.pools.app.Config.App.Secret, user, "/v1/workspaces/"+ws.String()+"/pools/"+poolID.String()+"/files/"+fileID+"/media", url.Values{
		"folder_id": {c.Query("folder_id")}, "stream": {"true"},
	})
}
