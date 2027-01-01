package handlers

import (
	"net/url"
	"strconv"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
)

// signThumbnails adds a URL that <img> can load. It stays the same for a whole
// UTC day, so the browser cache can answer repeat views.
func signThumbnails(secret string, owner categoryOwner, data []categoryEntry, now time.Time) {
	if secret == "" {
		return
	}
	const day = 24 * time.Hour
	until := now.UTC().Truncate(day).Add(2 * day)
	for i := range data {
		f := &data[i]
		key, readPath := f.Prefix+f.Name, ""
		if f.Source != "" && f.Source != "my_drive" {
			key, readPath = f.ID, f.ID
		}
		if f.ProviderSlug != "google_drive" || f.ID == "" || f.NoDownload || f.Source == "unlinked" || !validDrivePath(key) {
			continue
		}
		path := "/v1/workspaces/" + owner.workspace.String() + "/drive/" + f.AccountID + "/media"
		query := url.Values{"key": {key}, "id": {f.ID}, "read_path": {readPath}, "preview": {"true"}, "thumbnail": {"true"}}
		if !f.LastModified.IsZero() {
			query.Set("v", strconv.FormatInt(f.LastModified.UnixMilli(), 10))
		}
		f.ThumbnailURL = signMediaURLUntil(secret, owner.user, path, query, until)
	}
}

// sendThumbnail runs after the provider confirmed access, so a 304 is safe too.
// Without a version in the URL the response stays no-store.
func sendThumbnail(c fiber.Ctx, stream *driveStream, obj connectors.Object) error {
	version, err := strconv.ParseInt(c.Query("v"), 10, 64)
	if err != nil {
		return sendPreview(c, stream, obj, true)
	}
	const cached = "private, max-age=86400, immutable"
	etag := `"` + strconv.FormatInt(version, 10) + `"`
	c.Set(fiber.HeaderETag, etag)
	if c.Fresh() {
		stream.Close()
		c.Set(fiber.HeaderCacheControl, cached)
		return c.SendStatus(fiber.StatusNotModified)
	}
	c.Response().Header.Del(fiber.HeaderETag)
	if err := sendPreview(c, stream, obj, true); err != nil {
		return err
	}
	if c.Response().StatusCode() == fiber.StatusOK {
		c.Set(fiber.HeaderETag, etag)
		c.Set(fiber.HeaderCacheControl, cached)
	}
	return nil
}
