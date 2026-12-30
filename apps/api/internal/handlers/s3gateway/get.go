package s3gateway

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"

	"github.com/gofiber/fiber/v3"
)

func (h *handler) getObject(c fiber.Ctx, credential *models.S3Credential, bucketName, key string) error {
	conn, _, scopedKey, err := h.object(c.Context(), credential, bucketName, key)
	if err != nil {
		return h.sendError(c, err)
	}

	// The response body streams after this handler returns, so the context
	// must not be cancelled when the handler finishes.
	ctx := context.WithoutCancel(c.Context())

	head := string(c.Method()) == http.MethodHead
	span := ""
	if !head {
		span = singleRange(c.Get("Range"))
	}
	var reader io.ReadCloser
	var obj connectors.Object
	if head || span != "" {
		obj, err = conn.StatObject(ctx, scopedKey)
	} else {
		reader, obj, err = conn.GetObject(ctx, scopedKey)
	}
	if err != nil {
		return h.sendError(c, err)
	}
	// Clients that read in ranges send this to never mix two versions.
	if want := c.Get("If-Match"); want != "" && want != "*" && strings.Trim(want, `"`) != obj.ETag {
		if reader != nil {
			reader.Close()
		}
		return h.sendError(c, errPrecondition)
	}
	length := obj.Size
	if want := c.Get("If-Range"); span != "" && (want == "" || strings.Trim(want, `"`) == obj.ETag) {
		start, end, ok := connectors.MediaRange(span, obj.Size)
		if !ok {
			c.Set("Content-Range", fmt.Sprintf("bytes */%d", obj.Size))
			return h.sendError(c, errInvalidRange)
		}
		part, current, err := connectors.ReadRange(ctx, conn, scopedKey, start, end, obj.Size)
		if err != nil {
			return h.sendError(c, err)
		}
		// Google answers a range with its own ETag, but with the same file ID.
		if current.ETag != obj.ETag && current.ID != obj.ETag {
			part.Close()
			return h.sendError(c, errUnavailable)
		}
		reader, length = part, end-start+1
		c.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, obj.Size))
		c.Status(fiber.StatusPartialContent)
	} else if span != "" { // If-Range names another version: send all of this one
		if reader, obj, err = conn.GetObject(ctx, scopedKey); err != nil {
			return h.sendError(c, err)
		}
		length = obj.Size
	}

	c.Set("Accept-Ranges", "bytes")
	c.Set("ETag", `"`+obj.ETag+`"`)
	c.Set("Last-Modified", obj.LastModified.UTC().Format(http.TimeFormat))
	if obj.ContentType != "" {
		c.Set("Content-Type", obj.ContentType)
	}
	if head {
		// fasthttp computes Content-Length from the (empty) body; set it
		// explicitly on the response header instead. SendStatus is avoided:
		// it fills the body with the status text ("OK", 2 bytes), which
		// would override the advertised length.
		c.Response().Header.SetContentLength(int(obj.Size))
		c.Response().ResetBody()
		c.Response().SetStatusCode(fiber.StatusOK)
		return nil
	}

	// fasthttp closes the stream after writing the response.
	return c.SendStream(reader, int(length))
}

var rangeForm = regexp.MustCompile(`^bytes=(\d*)-(\d*)$`)

// singleRange returns the header if it is one well-formed range. HTTP lets a
// server ignore anything else and send the whole object.
func singleRange(header string) string {
	m := rangeForm.FindStringSubmatch(strings.TrimSpace(header))
	if m == nil || m[1] == "" && m[2] == "" {
		return ""
	}
	first, err1 := strconv.ParseUint(m[1], 10, 64)
	last, err2 := strconv.ParseUint(m[2], 10, 64)
	if err1 == nil && err2 == nil && last < first {
		return ""
	}
	return m[0]
}
