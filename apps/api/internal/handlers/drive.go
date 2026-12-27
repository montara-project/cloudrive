package handlers

import (
	"bytes"
	"errors"
	"io"
	"io/fs"
	"mime"
	"path"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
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
		if _, err = requireOrgMember(ctx, h.app, workspace.OrganizationID, user, "owner", "admin"); err != nil {
			return err
		}
		accountID, err := pathID(c, "accountId", "Invalid account id")
		if err != nil {
			return err
		}
		account, provider, err := h.app.Repositories.StorageAccount.GetWithProvider(ctx, accountID)
		if err != nil {
			return err
		}
		if account.WorkspaceID != ws || account.DeletedAt != nil || account.Status != "active" || !provider.IsActive || provider.DeletedAt != nil {
			return apperr.ErrNotFound
		}
		conn, err := ConnectorRegistry(h.app).For(ctx, connectors.AccountInput{ID: account.ID, Settings: account.Settings}, provider.Protocol, provider.Slug)
		if err != nil {
			return apperr.New(apperr.KindBadGateway, "Could not connect to storage account")
		}
		editor, ok := conn.(connectors.DriveEditor)
		if !ok {
			return driveError(connectors.ErrNotSupported)
		}
		return executeDrive(c, editor, action)
	}
}

func executeDrive(c fiber.Ctx, editor connectors.DriveEditor, action string) error {
	op := connectors.DriveOperation{Action: action, Key: c.Query("key"), Destination: c.Query("destination")}
	if !validDrivePath(op.Key) || (action == "rename" && (!validDrivePath(op.Destination) || strings.Contains(op.Destination, "/"))) ||
		(action == "move" && (!c.Request().URI().QueryArgs().Has("destination") || op.Destination != "" && !validDrivePath(op.Destination))) {
		return driveError(connectors.ErrInvalidPath)
	}
	if action == "upload" {
		op.Size = int64(c.Request().Header.ContentLength())
		if op.Size < 0 || op.Size > maxDriveUpload {
			c.RequestCtx().SetConnectionClose()
			return c.Status(413).JSON(fiber.Map{"message": "Upload requires a known size of at most 64 MiB"})
		}
		// Keep the default short read deadline on ordinary API requests.
		if conn := c.RequestCtx().Conn(); conn != nil {
			_ = conn.SetReadDeadline(time.Now().Add(3 * time.Minute))
		}
		op.Body = c.Request().BodyStream()
		if op.Body == nil {
			op.Body = bytes.NewReader(c.Request().Body())
		}
		op.Body = io.LimitReader(op.Body, op.Size)
		op.ContentType = mime.TypeByExtension(path.Ext(op.Key))
		if op.ContentType == "" {
			op.ContentType = "application/octet-stream"
		}
	}
	body, obj, err := editor.Drive(c.Context(), op)
	if err != nil {
		return driveError(err)
	}
	if action != "download" {
		return c.SendStatus(204)
	}
	c.Set("Cache-Control", "private, no-store")
	c.Set("Content-Type", "application/octet-stream")
	c.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": path.Base(obj.Key)}))
	return c.SendStream(body, int(obj.Size))
}

func driveError(err error) error {
	switch {
	case errors.Is(err, connectors.ErrDenied), errors.Is(err, fs.ErrPermission):
		return apperr.ErrForbidden
	case errors.Is(err, connectors.ErrMissing), errors.Is(err, fs.ErrNotExist):
		return apperr.New(apperr.KindNotFound, "File or destination folder not found")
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
