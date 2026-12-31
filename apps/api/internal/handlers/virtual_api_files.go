package handlers

import (
	"bytes"
	"context"
	"errors"
	"io"
	"io/fs"
	"mime"
	"path"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const (
	virtualMaxKey     = 1024
	virtualUploadTime = 30 * time.Minute
)

// virtualCreator stores a new key and never replaces one. The same token
// returns the object an earlier try of the same upload has stored.
type virtualCreator interface {
	CreateObject(ctx context.Context, key string, r io.Reader, size int64, contentType, token string) (connectors.Object, error)
}

type virtualEntry struct {
	Type        string     `json:"type"`
	Key         string     `json:"key"`
	Name        string     `json:"name"`
	Size        *int64     `json:"size"`
	ContentType string     `json:"content_type"`
	ETag        string     `json:"etag"`
	ModifiedAt  *time.Time `json:"modified_at"`
}

func virtualFile(o connectors.Object) virtualEntry {
	e := virtualEntry{Type: "file", Key: o.Key, Name: path.Base(o.Key), Size: &o.Size, ContentType: o.ContentType, ETag: o.ETag}
	if !o.LastModified.IsZero() {
		e.ModifiedAt = &o.LastModified
	}
	return e
}

func virtualError(err error) error {
	var known *apperr.Error
	switch {
	case errors.As(err, &known):
		return err
	case errors.Is(err, ErrCapacityFull), errors.Is(err, connectors.ErrPoolStorageFull):
		return apperr.New(apperr.KindUnprocessable, "No account in this pool has enough free space for this file")
	case errors.Is(err, connectors.ErrPoolUnavailable):
		return apperr.New(apperr.KindBadGateway, "A storage account of this pool is unavailable. Try again later.")
	}
	return driveError(err)
}

// pool opens the pool of the path for reading, or for owners and admins only.
func (h *virtualAPI) pool(c fiber.Ctx, write bool) (connectors.Connector, error) {
	scope := h.reader
	if write {
		scope = func(c fiber.Ctx) (uuid.UUID, error) {
			ws, _, err := (&poolHandler{app: h.app}).scope(c)
			return ws, err
		}
	}
	ws, err := scope(c)
	if err != nil {
		return nil, err
	}
	id, err := pathID(c, "poolId", "Invalid pool id")
	if err != nil {
		return nil, err
	}
	conn, err := h.open(c.Context(), h.app, ws, id)
	if err != nil {
		return nil, virtualError(err)
	}
	return conn, nil
}

// virtualQueryKey accepts any stored file key, including ones written through
// S3. The clone outlives the request buffer.
func virtualQueryKey(c fiber.Ctx) (string, error) {
	key := strings.Clone(c.Query("key"))
	if err := virtualKey(key); err != nil {
		return "", driveError(err)
	}
	return key, nil
}

func (h *virtualAPI) Files(c fiber.Ctx) error {
	conn, err := h.pool(c, false)
	if err != nil {
		return err
	}
	prefix := strings.Clone(c.Query("prefix"))
	if prefix != "" && !strings.HasSuffix(prefix, "/") {
		prefix += "/"
	}
	limit, err := strconv.Atoi(c.Query("limit", "200"))
	if err != nil || limit < 1 || limit > 500 || len(prefix) > virtualMaxKey || !utf8.ValidString(prefix) || strings.ContainsRune(prefix, 0) {
		return badVirtual("Invalid prefix or limit")
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolTimeout)
	defer cancel()
	page, err := conn.ListObjects(ctx, prefix, "/", strings.Clone(c.Query("cursor")), limit)
	if err != nil {
		return virtualError(err)
	}
	entries := make([]virtualEntry, 0, len(page.CommonPrefixes)+len(page.Objects))
	for _, folder := range page.CommonPrefixes {
		entries = append(entries, virtualEntry{Type: "folder", Key: folder, Name: path.Base(folder)})
	}
	for _, o := range page.Objects {
		if o.Key != prefix { // the marker S3 clients write for the folder itself
			entries = append(entries, virtualFile(o))
		}
	}
	var next *string
	if page.IsTruncated {
		next = &page.NextContinuationToken
	}
	return dtos.Response(c, fiber.StatusOK, entries, dtos.Metadata{"next_cursor": next}, "")
}

// virtualClientBody fails a read when the client sends nothing for a minute. Provider
// time after the last byte does not count.
type virtualClientBody struct {
	io.Reader
	deadline func(time.Time) error
}

func (b virtualClientBody) Read(p []byte) (int, error) {
	_ = b.deadline(time.Now().Add(time.Minute))
	return b.Reader.Read(p)
}

func (h *virtualAPI) Upload(c fiber.Ctx) error {
	size := int64(c.Request().Header.ContentLength())
	if size < 0 || size > maxDriveUpload {
		c.RequestCtx().SetConnectionClose()
		return c.Status(fiber.StatusRequestEntityTooLarge).JSON(fiber.Map{"message": "Upload requires a known size of at most 64 MiB"})
	}
	var body io.Reader = c.Request().BodyStream()
	if c.Request().BodyStream() == nil {
		body = bytes.NewReader(c.Request().Body())
	}
	body = io.LimitReader(virtualClientBody{body, c.RequestCtx().Conn().SetReadDeadline}, size)
	obj, err := h.store(c, body, size)
	if err == nil {
		return dtos.OK(c, virtualFile(obj))
	}
	// Read the bounded rest, so that a client still sending gets the answer.
	if _, readErr := io.Copy(io.Discard, body); readErr != nil {
		c.RequestCtx().SetConnectionClose()
	}
	if errors.Is(err, connectors.ErrCollision) || errors.Is(err, fs.ErrExist) {
		replacing := c.Query("replace") == "true"
		return c.Status(fiber.StatusConflict).JSON(fiber.Map{"message": "A file or folder with this name already exists", "canReplace": !replacing})
	}
	return virtualError(err)
}

func (h *virtualAPI) store(c fiber.Ctx, body io.Reader, size int64) (connectors.Object, error) {
	var none connectors.Object
	conn, err := h.pool(c, true)
	if err != nil {
		return none, err
	}
	key, err := virtualQueryKey(c)
	if err != nil {
		return none, err
	}
	if !validDrivePath(key) {
		return none, connectors.ErrInvalidPath
	}
	token := uuid.New()
	if raw := c.Query("upload_id"); raw != "" {
		if token, err = uuid.Parse(raw); err != nil {
			return none, badVirtual("Invalid upload id")
		}
	}
	contentType := mime.TypeByExtension(path.Ext(key))
	if contentType == "" {
		contentType = fiber.MIMEOctetStream
	}
	ctx, cancel := context.WithTimeout(c.Context(), virtualUploadTime)
	defer cancel()
	var obj connectors.Object
	if c.Query("replace") == "true" {
		obj, err = conn.PutObject(ctx, key, body, size, contentType)
	} else if creator, ok := conn.(virtualCreator); ok {
		obj, err = creator.CreateObject(ctx, key, body, size, contentType, token.String())
	} else {
		err = connectors.ErrNotSupported
	}
	obj.Key = key
	return obj, err
}

// Download sends the file, or with preview=true only a format that is safe to show.
func (h *virtualAPI) Download(c fiber.Ctx) error {
	conn, err := h.pool(c, false)
	if err != nil {
		return err
	}
	key, err := virtualQueryKey(c)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithCancel(c.Context())
	stream := &driveStream{idle: time.Minute, cancel: cancel, deadline: c.RequestCtx().Conn().SetWriteDeadline}
	stream.timer = time.AfterFunc(stream.idle, cancel)
	c.Set("X-Content-Type-Options", "nosniff")
	preview := c.Query("preview") == "true"
	if preview && (c.Query("stream") == "true" || c.Get("Range") != "") && mediaExtension(key) {
		return sendMedia(c, ctx, stream, virtualDrive{conn}, connectors.DriveOperation{ID: c.Params("poolId"), Key: key})
	}
	body, obj, err := conn.GetObject(ctx, key)
	if err != nil {
		stream.Close()
		return virtualError(err)
	}
	stream.Reader, stream.body = body, body
	c.Set(fiber.HeaderContentType, fiber.MIMEOctetStream)
	c.Set(fiber.HeaderContentDisposition, mime.FormatMediaType("attachment", map[string]string{"filename": path.Base(key)}))
	if preview {
		return sendPreview(c, stream, obj, false)
	}
	return c.SendStream(stream, int(obj.Size))
}

func (h *virtualAPI) DeleteFile(c fiber.Ctx) error {
	conn, err := h.pool(c, true)
	if err != nil {
		return err
	}
	key, err := virtualQueryKey(c)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolTimeout)
	defer cancel()
	if err := conn.DeleteObject(ctx, key); err != nil {
		return virtualError(err)
	}
	return c.SendStatus(fiber.StatusNoContent)
}
