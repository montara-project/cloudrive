package handlers

import (
	"context"
	"errors"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
)

func (h *s3GatewayHandler) Tools704(op string) fiber.Handler {
	return func(c fiber.Ctx) error {
		c.Set("Cache-Control", "private, no-store")
		user, err := currentUser(c)
		if err != nil {
			return err
		}
		ws, err := pathID(c, "wsId", "Invalid workspace id")
		if err != nil {
			return err
		}
		id, err := pathID(c, "accountId", "Invalid account id")
		if err != nil {
			return err
		}
		ctx, cancel := context.WithTimeout(c.Context(), 45*time.Second)
		defer cancel()
		workspace, err := h.app.Repositories.Workspace.Get(ctx, ws)
		if err != nil {
			return err
		}
		var roles []string
		if op == "restore" || op == "cancel" || op == "status" {
			roles = []string{"owner", "admin"}
		}
		if _, err = requireOrgMember(ctx, h.app, workspace.OrganizationID, user, roles...); err != nil {
			return err
		}
		if op == "cancel" || op == "status" {
			return inspect704(c, owner704{ws, id, user}, op == "cancel")
		}
		if op == "restore" {
			q := connectors.Tools704Request{}
			if len(c.Body()) > 8192 || c.Bind().JSON(&q) != nil {
				return apperr.New(apperr.KindBadRequest, "Invalid revision request")
			}
			return h.start704(ctx, c, owner704{ws, id, user}, q)
		}
		account, conn, err := h.googleAccount(ctx, ws, id)
		if err != nil {
			return err
		}
		provider, ok := conn.(connectors.Tools704Provider)
		if !ok {
			return driveError(connectors.ErrNotSupported)
		}
		q := connectors.Tools704Request{ID: c.Query("id"), Trashed: c.Query("trashed") == "true", Token: c.Query("token"), Format: c.Query("format"), Name: c.Query("name"), Text: c.Query("text"), Owner: c.Query("owner"), Kind: c.Query("kind"), After: c.Query("after"), Before: c.Query("before"), Starred: c.Query("starred")}
		data, err := provider.Tools704(ctx, account.Settings, op, q)
		if err != nil {
			switch {
			case errors.Is(err, connectors.ErrToolsConsent):
				return apperr.New(apperr.KindForbidden, "Reconnect Google Drive in Storage and grant the requested permissions.")
			case errors.Is(err, connectors.ErrToolsChanged):
				return apperr.New(apperr.KindConflict, "Version or permissions changed. Check the current file before trying again.")
			case errors.Is(err, connectors.ErrToolsPinned):
				return apperr.New(apperr.KindConflict, "The revision was kept permanently. Restore could not be verified. Check Google Drive.")
			case errors.Is(err, connectors.ErrToolsLimit):
				return apperr.New(apperr.KindBadRequest, "File exceeds the transfer limit.")
			default:
				return driveError(err)
			}
		}
		if op == "export" {
			c.Set("Content-Disposition", "attachment")
			c.Set("Content-Type", "application/octet-stream")
			c.Set("X-Content-Type-Options", "nosniff")
			return c.Send(data.([]byte))
		}
		return dtos.OK(c, data)
	}
}
