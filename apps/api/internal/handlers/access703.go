package handlers

import (
	"context"
	"encoding/json"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
)

func access703Roles(op string) []string {
	if op == "drives" || op == "children" {
		return nil
	}
	return []string{"owner", "admin"}
}
func (h *s3GatewayHandler) Access703(op string) fiber.Handler {
	return func(c fiber.Ctx) error {
		user, e := currentUser(c)
		if e != nil {
			return e
		}
		ws, e := pathID(c, "wsId", "Invalid workspace id")
		if e != nil {
			return e
		}
		id, e := pathID(c, "accountId", "Invalid account id")
		if e != nil {
			return e
		}
		ctx, cancel := context.WithTimeout(c.Context(), 40*time.Second)
		defer cancel()
		w, e := h.app.Repositories.Workspace.Get(ctx, ws)
		if e != nil {
			return e
		}
		m, e := requireOrgMember(ctx, h.app, w.OrganizationID, user, access703Roles(op)...)
		if e != nil {
			return e
		}
		accounts, e := h.app.Repositories.StorageAccount.DriveAccounts(ctx, ws, &id)
		if e != nil {
			return e
		}
		if len(accounts) != 1 || accounts[0].Provider.Slug != "google_drive" || accounts[0].ID != id {
			return apperr.ErrNotFound
		}
		con, e := h.driveConnector(ctx, accounts[0])
		if e != nil {
			return driveError(connectors.ErrNotSupported)
		}
		google, ok := con.(connectors.Access703)
		if !ok {
			return apperr.ErrForbidden
		}
		var req connectors.Access703Request
		if op == "change" {
			if len(c.Body()) > 8192 || json.Unmarshal(c.Body(), &req) != nil || req.Action == "" {
				return apperr.New(apperr.KindBadRequest, "Invalid Google access request")
			}
		} else {
			req.ID = c.Query("id")
			req.Page = c.Query("page")
		}
		res, e := google.GoogleAccess703(ctx, op, req, m.Role)
		if e != nil {
			return driveError(e)
		}
		c.Set("Cache-Control", "private, no-store")
		return dtos.OK(c, res)
	}
}
