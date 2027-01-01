package handlers

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"mime"
	"path"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode"
	"unicode/utf8"

	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const maxDriveUpload = 64 << 20

func validDrivePath(key string) bool {
	if !utf8.ValidString(key) || key == "" || strings.Contains(key, "\\") || strings.IndexFunc(key, unicode.IsControl) >= 0 {
		return false
	}
	for _, name := range strings.Split(key, "/") {
		if strings.TrimSpace(name) == "" || name == "." || name == ".." {
			return false
		}
	}
	return true
}

func (h *s3GatewayHandler) DriveAction(action string) fiber.Handler {
	return h.driveAction(action, h.driveEditor)
}
func (h *s3GatewayHandler) driveEditor(ctx context.Context, ws, accountID uuid.UUID) (connectors.DriveEditor, error) {
	accounts, err := h.app.Repositories.StorageAccount.DriveAccounts(ctx, ws, &accountID)
	if err != nil {
		return nil, err
	}
	if len(accounts) != 1 {
		return nil, apperr.ErrNotFound
	}
	conn, err := h.driveConnector(ctx, accounts[0])
	if err != nil {
		return nil, apperr.New(apperr.KindBadGateway, "Could not connect to storage account")
	}
	editor, ok := conn.(connectors.DriveEditor)
	if !ok {
		return nil, driveError(connectors.ErrNotSupported)
	}
	return editor, nil
}
func (h *s3GatewayHandler) driveAction(action string, load func(context.Context, uuid.UUID, uuid.UUID) (connectors.DriveEditor, error)) fiber.Handler {
	return func(c fiber.Ctx) error {
		user, err := currentUser(c)
		if err != nil {
			return err
		}
		ws, err := pathID(c, "wsId", "Invalid workspace id")
		if err != nil {
			return err
		}
		ctx := c.Context()
		workspace, err := h.app.Repositories.Workspace.Get(ctx, ws)
		if err != nil {
			return err
		}
		roles := []string{"owner", "admin"}
		if action == "download" {
			roles = nil
		}
		if _, err = requireOrgMember(ctx, h.app, workspace.OrganizationID, user, roles...); err != nil {
			return err
		}
		accountID, err := pathID(c, "accountId", "Invalid account id")
		if err != nil {
			return err
		}
		editor, err := load(ctx, ws, accountID)
		if err != nil {
			return err
		}
		return executeDrive(c, editor, action)
	}
}

func executeDrive(c fiber.Ctx, editor connectors.DriveEditor, action string) error {
	op := connectors.DriveOperation{ID: c.Query("id"), Action: action, Key: c.Query("key"), Destination: c.Query("destination")}
	op.ReadPath = c.Query("read_path")
	if op.ReadPath != "" && action != "download" {
		return driveError(connectors.ErrDenied)
	}
	if !validDrivePath(op.Key) || (action == "restore" && strings.TrimSpace(op.ID) == "") ||
		(action == "rename" && (!validDrivePath(op.Destination) || strings.Contains(op.Destination, "/"))) ||
		(action == "move" && (!c.Request().URI().QueryArgs().Has("destination") || op.Destination != "" && !validDrivePath(op.Destination))) {
		return driveError(connectors.ErrInvalidPath)
	}
	if connectors.IsVirtualBlob(op.Key) || connectors.IsVirtualBlob(op.Destination) {
		return driveError(connectors.ErrVirtualBlob)
	}
	if files, ok := editor.(connectors.Files701); ok && (action == "rename" || action == "move" || action == "trash" || action == "restore") {
		if op.ID == "" {
			return driveError(connectors.ErrInvalidPath)
		}
		change := connectors.File701Change{ID: op.ID, Key: op.Key, Action: action, Name: op.Destination, Destination: op.Destination, Confirm: c.Query("confirm"), Parent: c.Query("parent_id"), Folder: c.Query("folder_id")}
		ctx, cancel := context.WithTimeout(c.Context(), 30*time.Second)
		defer cancel()
		if err := files.Change701(ctx, nil, change); err != nil {
			return driveError(err)
		}
		return c.SendStatus(204)
	}
	if action == "upload" {
		op.Replace = c.Query("replace") == "true"
		if op.Replace && c.Query("keepBoth") == "true" {
			return driveError(connectors.ErrInvalidPath)
		}
		op.Size = int64(c.Request().Header.ContentLength())
		if op.Size < 0 || op.Size > maxDriveUpload {
			c.RequestCtx().SetConnectionClose()
			return c.Status(413).JSON(fiber.Map{"message": "Upload requires a known size of at most 64 MiB"})
		}
		op.Body = c.Request().BodyStream()
		if op.Body == nil {
			op.Body = bytes.NewReader(c.Request().Body())
		}

		op.ContentType = mime.TypeByExtension(path.Ext(op.Key))
		if op.ContentType == "" {
			op.ContentType = "application/octet-stream"
		}
	}
	ctx := c.Context()
	var stream *driveStream
	if action == "upload" || action == "download" {
		conn := c.RequestCtx().Conn()
		var cancel context.CancelFunc
		ctx, cancel = context.WithCancel(ctx)
		stream = &driveStream{idle: time.Minute, cancel: cancel, deadline: conn.SetWriteDeadline}
		stream.timer = time.AfterFunc(stream.idle, cancel)
		if action == "upload" {
			stream.deadline = conn.SetReadDeadline
			stream.Reader = op.Body
			stream.refresh()
			op.Body = io.LimitReader(stream, op.Size)
			op.UploadProgress = stream.refresh
			defer stream.Close()
		}
	}
	if action == "upload" {
		var saved string
		var err error
		if c.Query("keepBoth") == "true" {
			saved, err = connectors.UploadCopy(ctx, editor, op)
		} else {
			_, _, err = editor.Drive(ctx, op)
		}
		if err != nil {
			// A name check can fail before reading the first byte. Finish the
			// bounded request so early provider failures reach streaming clients.
			conflict := errors.Is(err, connectors.ErrCollision) || errors.Is(err, fs.ErrExist)
			var b2 *connectors.B2UploadError
			if conflict || errors.As(err, &b2) {
				if _, readErr := io.Copy(io.Discard, op.Body); readErr != nil {
					c.RequestCtx().SetConnectionClose()
				}
			}
			if conflict {
				return c.Status(409).JSON(fiber.Map{
					"message":    "Name already exists or is ambiguous. Choose a unique name.",
					"canReplace": c.Query("keepBoth") != "true" && errors.Is(err, connectors.ErrReplaceable),
				})
			}
			return driveError(err)
		}
		if saved != "" {
			return c.JSON(fiber.Map{"key": saved})
		}
		return c.SendStatus(204)
	}
	if action == "download" {
		c.Set("X-Content-Type-Options", "nosniff")
		c.Set("Cache-Control", "private, no-store")
		if c.Query("preview") == "true" {
			if (c.Query("stream") == "true" || c.Get("Range") != "") && mediaExtension(op.Key) {
				return sendMedia(c, ctx, stream, editor, op)
			}
			op.Thumbnail = c.Query("thumbnail") == "true"
		} else if ranged, ok := editor.(interface{ SupportsDownloadRange() bool }); ok && ranged.SupportsDownloadRange() {
			c.Set("Accept-Ranges", "bytes")
			if c.Get("If-Range") == "" {
				op.Range = c.Get("Range")
			}
		}
	}
	body, obj, err := editor.Drive(ctx, op)
	if op.Range != "" && obj.Key != "" {
		start, end, ok := connectors.MediaRange(op.Range, obj.Size)
		if !ok {
			stream.body = body
			stream.Close()
			c.Set("Content-Range", fmt.Sprintf("bytes */%d", obj.Size))
			return c.SendStatus(416)
		}
		if err == nil {
			c.Status(206)
			c.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, obj.Size))
			obj.Size = end - start + 1
			body = struct {
				io.Reader
				io.Closer
			}{io.LimitReader(body, obj.Size), body}
		}
	}
	if err != nil {
		if action == "download" {
			stream.Close()
			return downloadError(c, op, err)
		}
		return driveError(err)
	}
	if action != "download" {
		return c.SendStatus(204)
	}
	c.Set("Cache-Control", "private, no-store")
	c.Set("Content-Type", "application/octet-stream")
	c.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": path.Base(obj.Key)}))
	stream.Reader, stream.body = body, body
	if op.Thumbnail {
		return sendThumbnail(c, stream, obj)
	}
	if c.Query("preview") == "true" {
		return sendPreview(c, stream, obj, false)
	}
	// A random-access body can serve attachment ranges from the same
	// open file, including types that do not support media previews.
	if reader, ok := body.(io.ReaderAt); ok {
		c.Set("Accept-Ranges", "bytes")
		if value := c.Get("Range"); value != "" && c.Get("If-Range") == "" {
			start, end, ok := connectors.MediaRange(value, obj.Size)
			if !ok {
				stream.Close()
				c.Set("Content-Range", fmt.Sprintf("bytes */%d", obj.Size))
				return c.SendStatus(416)
			}
			c.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, obj.Size))
			c.Status(206)
			stream.Reader = io.NewSectionReader(reader, start, end-start+1)
			return c.SendStream(stream, int(end-start+1))
		}
	}
	return c.SendStream(stream, int(obj.Size))
}

func downloadError(c fiber.Ctx, op connectors.DriveOperation, err error) error {
	mapped := driveError(err)
	if status, _ := apperr.From(mapped); status != 409 {
		return mapped
	}
	cause := "storage"
	switch {
	case errors.Is(err, connectors.ErrAmbiguousPath):
		cause = "ambiguous_path"
	case errors.Is(err, syscall.ENOTEMPTY):
		cause = "not_empty"
	case errors.Is(err, fs.ErrExist):
		cause = "exists"
	}
	return downloadConflict(c, op, cause)
}

func downloadConflict(c fiber.Ctx, op connectors.DriveOperation, cause string) error {
	slog.Warn("drive download conflict", "cause", cause, "preview", c.Query("preview") == "true", "thumbnail", op.Thumbnail, "range", op.Range != "", "read_path", op.ReadPath != "", "has_id", op.ID != "")
	return apperr.New(apperr.KindConflict, "Could not verify the selected file. Refresh the folder and select it again.")
}

func driveError(err error) error {
	var failure *connectors.B2UploadError
	if errors.As(err, &failure) {
		return apperr.New(apperr.KindBadGateway, "%s", failure.Error())
	}
	switch {
	case errors.Is(err, connectors.ErrPartial701):
		return apperr.New(apperr.KindBadGateway, "Copy incomplete. Inspect the destination before copying again.")
	case errors.Is(err, connectors.ErrGoogleQuota):
		return apperr.New(apperr.KindTooManyRequests, "Google Drive quota exceeded. Check available storage or try again later.")
	case errors.Is(err, connectors.ErrVirtualBlob):
		return apperr.New(apperr.KindForbidden, "This belongs to a storage pool. Open the pool to manage its files.")
	case errors.Is(err, connectors.ErrDenied), errors.Is(err, fs.ErrPermission):
		return apperr.ErrForbidden
	case errors.Is(err, connectors.ErrMissing), errors.Is(err, fs.ErrNotExist):
		return apperr.New(apperr.KindNotFound, "File or destination folder not found")
	case errors.Is(err, syscall.ENOTEMPTY):
		return apperr.New(apperr.KindConflict, "Folder is not empty")
	case errors.Is(err, connectors.ErrCollision), errors.Is(err, fs.ErrExist):
		return apperr.New(apperr.KindConflict, "Name already exists or is ambiguous. Choose a unique name.")
	case errors.Is(err, connectors.ErrInvalidPath):
		return apperr.New(apperr.KindBadRequest, "Invalid name or destination folder")
	case errors.Is(err, connectors.ErrNotSupported):
		return apperr.New(apperr.KindBadRequest, "Operation unavailable for this file or account")
	default:
		return apperr.New(apperr.KindBadGateway, "Storage provider could not complete the operation")
	}
}

// fasthttp sets its response deadline after the handler returns. Refresh it
// as the stream is consumed, and cancel provider I/O if progress stops.
type driveStream struct {
	mu     sync.Mutex
	closed bool
	io.Reader
	body     io.Closer
	deadline func(time.Time) error
	idle     time.Duration
	timer    *time.Timer
	cancel   context.CancelFunc
}

func (s *driveStream) refresh() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return
	}
	_ = s.deadline(time.Now().Add(s.idle))
	s.timer.Reset(s.idle)
}

func (s *driveStream) Read(p []byte) (int, error) {
	n, err := s.Reader.Read(p)
	if n > 0 {
		s.refresh()
	}
	return n, err
}

func (s *driveStream) Close() error {
	s.mu.Lock()
	s.closed = true
	s.timer.Stop()
	s.mu.Unlock()
	s.cancel()
	if s.body != nil {
		return s.body.Close()
	}
	return nil
}
