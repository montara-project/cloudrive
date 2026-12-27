package handlers

import (
	"context"
	"strings"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
)

func (h *s3GatewayHandler) Files701(c fiber.Ctx) error {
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
	ctx, cancel := context.WithTimeout(c.Context(), 2*time.Minute)
	defer cancel()
	workspace, err := h.app.Repositories.Workspace.Get(ctx, ws)
	if err != nil {
		return err
	}
	var op connectors.File701Change
	var roles []string
	write := c.Method() == fiber.MethodPost
	if write {
		if c.Bind().Body(&op) != nil || op.ID == "" || !validDrivePath(op.Key) {
			return driveError(connectors.ErrInvalidPath)
		}
		roles = []string{"owner", "admin"}
		if op.Action == "delete" {
			roles = []string{"owner"}
		}
	}
	if _, err = requireOrgMember(ctx, h.app, workspace.OrganizationID, user, roles...); err != nil {
		return err
	}
	account, conn, err := h.googleAccount(ctx, ws, id)
	if err != nil {
		return err
	}
	files, ok := conn.(connectors.Files701)
	if !ok {
		return driveError(connectors.ErrNotSupported)
	}
	c.Set("Cache-Control", "private, no-store")
	if write {
		if err = files.Change701(ctx, account.Settings, op); err != nil {
			return driveError(err)
		}
		return dtos.OK(c, fiber.Map{"ok": true})
	}
	page, err := files.Children701(ctx, account.Settings, c.Query("id"), strings.TrimSuffix(c.Query("prefix"), "/"), c.Query("token"))
	if err != nil {
		return driveError(err)
	}
	return dtos.OK(c, fiber.Map{"entries": metadataEntries(page, account), "ids": page.Breadcrumbs, "partial": page.Partial, "next_token": page.Next})
}
