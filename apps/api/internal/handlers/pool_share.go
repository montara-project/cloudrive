package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func (p poolView) checkAddition(id uuid.UUID, permission string) error {
	for _, m := range p.Members {
		if m.AccountID == id || permission != "" && m.permissionID == permission {
			return apperr.New(apperr.KindConflict, "This Google account is already a pool member")
		}
	}
	if len(p.Members) >= poolMaxMembers {
		return apperr.New(apperr.KindConflict, "This pool already has %d accounts", poolMaxMembers)
	}
	return nil
}

func (h *poolHandler) ShareMember(c fiber.Ctx) error {
	ws, user, id, err := h.poolScope(c)
	if err != nil {
		return err
	}
	var req struct {
		Account uuid.UUID `json:"account_id"`
	}
	if len(c.Body()) > 1024 || json.Unmarshal(c.Body(), &req) != nil || req.Account == uuid.Nil {
		return apperr.New(apperr.KindBadRequest, "Choose a connected Google Drive account")
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolTimeout)
	defer cancel()
	pool, err := loadPool(ctx, h.app.DB, ws, id)
	if err != nil {
		return err
	}
	if err := pool.checkAddition(req.Account, ""); err != nil {
		return err
	}
	accounts, err := h.pick(ctx, ws, []uuid.UUID{pool.OwnerAccountID, req.Account})
	if err != nil {
		return err
	}
	target := accounts[1]
	if target.AccountEmail == nil || strings.TrimSpace(*target.AccountEmail) == "" {
		return apperr.New(apperr.KindUnprocessable, "Reconnect the selected account to provide its Google email")
	}
	targetSource, err := h.open(ctx, target)
	if err != nil {
		return driveError(err)
	}
	recipient, ok := targetSource.(connectors.GooglePoolSharing)
	if !ok {
		return driveError(connectors.ErrNotSupported)
	}
	identity, _, err := recipient.BalanceAccount(ctx)
	if err != nil || identity.PermissionID == "" {
		return apperr.New(apperr.KindBadGateway, "Could not verify the selected Google account and quota. Check its connection and try again.")
	}
	if !strings.EqualFold(identity.Email, *target.AccountEmail) {
		return apperr.New(apperr.KindConflict, "The Google email changed. Reconnect the selected account before sharing.")
	}
	owner := h.inspect(ctx, accounts[:1], pool.FolderID)[0]
	if errors.Is(owner.err, connectors.ErrGoogleQuota) {
		return driveError(owner.err)
	}
	if !owner.canOwn() {
		return apperr.New(apperr.KindUnprocessable, "Check folder ownership and reconnect the owner with full Google Drive access")
	}
	sharer, ok := owner.source.(connectors.GooglePoolSharing)
	if !ok {
		return driveError(connectors.ErrNotSupported)
	}

	// Serialize grants with membership changes, demotions and disconnects.
	err = h.tx(ctx, ws, user, func(tx *sql.Tx) error {
		if err := lockPool(ctx, tx, ws, id); err != nil {
			return err
		}
		if err := lockAccounts(ctx, tx, ws, accounts); err != nil {
			return err
		}
		current, err := loadPool(ctx, tx, ws, id)
		if err != nil {
			return err
		}
		if err := current.checkAddition(req.Account, identity.PermissionID); err != nil {
			return err
		}
		if current.FolderID != pool.FolderID || current.OwnerAccountID != owner.account.ID {
			return errPoolChanged
		}
		for _, m := range current.Members {
			if m.Role == "owner" && m.permissionID != owner.folder.Account.PermissionID {
				return errPoolChanged
			}
		}
		googleCtx, stop := context.WithTimeout(ctx, poolGoogleTimeout)
		defer stop()
		permission, err := sharer.PoolShare(googleCtx, pool.FolderID, identity)
		switch {
		case errors.Is(err, connectors.ErrPoolShareScope):
			return apperr.New(apperr.KindUnprocessable, "Reconnect the folder owner with full Google Drive access")
		case errors.Is(err, connectors.ErrDenied), errors.Is(err, connectors.ErrGoogleAccountDenied):
			return apperr.New(apperr.KindUnprocessable, "Google blocked sharing. Check the owner's sharing permissions, Drive access and organization policy.")
		case errors.Is(err, connectors.ErrGoogleQuota):
			return driveError(err)
		case err != nil:
			return apperr.New(apperr.KindBadGateway, "Could not confirm sharing in Google Drive. Check the folder and try again.")
		}
		check := poolCheck{account: target, source: targetSource}
		check.folder, check.err = targetSource.PoolInspect(googleCtx, pool.FolderID)
		if !check.canJoin(owner.folder.Account.PermissionID) || check.folder.Account.PermissionID != permission || permission != identity.PermissionID {
			return apperr.New(apperr.KindBadGateway, "Folder shared, but Editor access or quota could not be verified. Try adding the account again.")
		}
		if err := insertPoolMember(ctx, tx, ws, user, id, check, "member"); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, "UPDATE storage_pools SET updated_at=now() WHERE id=$1", id); err != nil {
			return err
		}
		pool, err = loadPool(ctx, tx, ws, id)
		return err
	})
	if err != nil {
		return err
	}
	return dtos.OK(c, pool)
}
