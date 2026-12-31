package s3gateway

import (
	"context"
	"encoding/xml"
	"io"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"

	"github.com/gofiber/fiber/v3"
)

type copyObjectResult struct {
	XMLName      xml.Name  `xml:"CopyObjectResult"`
	ETag         string    `xml:"ETag"`
	LastModified time.Time `xml:"LastModified"`
}

type copyPartResult struct {
	XMLName      xml.Name  `xml:"CopyPartResult"`
	ETag         string    `xml:"ETag"`
	LastModified time.Time `xml:"LastModified"`
}

type copySource struct {
	conn        connectors.Connector
	bucket, key string
	scoped      string
	obj         connectors.Object
}

// source opens X-Amz-Copy-Source. It passes the same workspace and root prefix
// checks as a read of it.
func (h *handler) source(ctx context.Context, c fiber.Ctx, credential *models.S3Credential) (copySource, error) {
	var s copySource
	for _, name := range []string{"X-Amz-Copy-Source-If-None-Match", "X-Amz-Copy-Source-If-Modified-Since", "X-Amz-Copy-Source-If-Unmodified-Since"} {
		if c.Get(name) != "" { // ignoring a condition can lose data
			return s, errNotImplemented
		}
	}
	path, version, _ := strings.Cut(c.Get("X-Amz-Copy-Source"), "?")
	if version != "" {
		return s, errNotImplemented
	}
	// Clients may encode the slash after the bucket too.
	path, err := url.PathUnescape(path)
	var ok bool
	s.bucket, s.key, ok = strings.Cut(strings.TrimPrefix(path, "/"), "/")
	if err != nil || !ok || s.key == "" {
		return s, errInvalidArgument
	}
	if s.conn, _, s.scoped, err = h.object(ctx, credential, s.bucket, url.PathEscape(s.key)); err != nil {
		return s, err
	}
	if s.obj, err = s.conn.StatObject(ctx, s.scoped); err != nil {
		return s, err
	}
	if want := c.Get("X-Amz-Copy-Source-If-Match"); want != "" && want != "*" && strings.Trim(want, `"`) != s.obj.ETag {
		return s, errPrecondition
	}
	return s, nil
}

// copyObject streams one object into another key.
func (h *handler) copyObject(c fiber.Ctx, credential *models.S3Credential, bucketName, key string) error {
	if c.Get("If-Match") != "" || c.Get("If-None-Match") != "" {
		return h.sendError(c, errNotImplemented)
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Context()), 30*time.Minute)
	defer cancel()
	from, err := h.source(ctx, c, credential)
	if err != nil {
		return h.sendError(c, err)
	}
	to, _, scoped, err := h.object(ctx, credential, bucketName, key)
	if err != nil {
		return h.sendError(c, err)
	}

	decoded, _ := url.PathUnescape(key)
	obj := from.obj
	// A copy onto itself only changes metadata, which is not stored. Writing
	// the file over itself while reading it would destroy it.
	if from.bucket != bucketName || from.key != decoded {
		if obj, err = stream(ctx, from.conn, from.scoped, to, scoped, c.Get("Content-Type")); err != nil {
			return h.sendError(c, err)
		}
	}
	return h.sendXML(c, 200, copyObjectResult{ETag: `"` + obj.ETag + `"`, LastModified: obj.LastModified.UTC()})
}

var partRange = regexp.MustCompile(`^bytes=(\d+)-(\d+)$`)

// copyPart fills one part of an upload from a range of another object.
func (h *handler) copyPart(ctx context.Context, c fiber.Ctx, credential *models.S3Credential, to connectors.Connector, scoped, uploadID string, part int) error {
	from, err := h.source(ctx, c, credential)
	if err != nil {
		return h.sendError(c, err)
	}
	size := from.obj.Size
	var body io.ReadCloser
	if span := c.Get("X-Amz-Copy-Source-Range"); span != "" {
		m := partRange.FindStringSubmatch(span)
		if m == nil {
			return h.sendError(c, errInvalidArgument)
		}
		start, err1 := strconv.ParseInt(m[1], 10, 64)
		end, err2 := strconv.ParseInt(m[2], 10, 64)
		if err1 != nil || err2 != nil || end < start || end >= size {
			return h.sendError(c, errInvalidRange)
		}
		body, _, err = connectors.ReadRange(ctx, from.conn, from.scoped, start, end, size)
		size = end - start + 1
	} else {
		body, _, err = from.conn.GetObject(ctx, from.scoped)
	}
	if err != nil {
		return h.sendError(c, err)
	}
	defer body.Close()
	etag, err := to.UploadPart(ctx, scoped, uploadID, part, body, size)
	if err != nil {
		return h.sendError(c, uploadError(err))
	}
	return h.sendXML(c, 200, copyPartResult{ETag: `"` + etag + `"`, LastModified: time.Now().UTC()})
}

func stream(ctx context.Context, from connectors.Connector, fromKey string, to connectors.Connector, toKey, contentType string) (connectors.Object, error) {
	body, obj, err := from.GetObject(ctx, fromKey)
	if err != nil {
		return connectors.Object{}, err
	}
	defer body.Close()
	if contentType == "" {
		contentType = obj.ContentType
	}
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	stored, err := to.PutObject(ctx, toKey, body, obj.Size, contentType)
	if err == nil && stored.LastModified.IsZero() {
		stored.LastModified = time.Now()
	}
	return stored, err
}
