package handlers

import (
	"context"
	"database/sql"
	"errors"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// Load counts separately so unavailable Google accounts never block the pool list.
func (h *s3GatewayHandler) cleanupPools(c fiber.Ctx) error {
	o, err := h.cleanupAccess(c)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(c.Context(), cleanupQueryTimeout)
	defer cancel()
	pools, err := loadPools(ctx, h.app.DB, o.ws, nil)
	if err != nil {
		return err
	}
	ph := poolHandler{app: h.app}
	accounts, err := ph.accountsFrom(ctx, o.ws, poolAccountSources+` AND EXISTS(SELECT FROM storage_pool_members m JOIN storage_pools sp ON sp.id=m.pool_id WHERE m.account_id=a.id AND sp.workspace_id=a.workspace_id)`)
	if err != nil {
		return err
	}
	sources := map[uuid.UUID]connectors.CleanupSource{}
	for _, a := range accounts {
		conn, err := h.driveConnector(ctx, a.accountWithProvider)
		if err == nil {
			sources[a.ID], _ = conn.(connectors.CleanupSource)
		}
	}
	results := make([]*connectors.FolderContents, len(pools))
	poolEach(len(pools), func(i int) {
		p := pools[i]
		for _, m := range p.Members {
			src := sources[m.AccountID]
			if src == nil {
				continue
			}
			totals, err := src.CleanupContents(ctx, p.FolderID, false)
			if err != nil {
				continue
			}
			totals.CanTrash = totals.CanTrash && m.AccountID == p.OwnerAccountID && m.Status == "ok"
			results[i] = &totals
			return
		}
	})
	if err := h.cleanupAuthorize(c.Context(), o); err != nil {
		return err
	}
	out := map[uuid.UUID]*connectors.FolderContents{}
	for i, p := range pools {
		out[p.ID] = results[i]
	}
	return dtos.OK(c, out)
}

type emptyRequest struct {
	Descendants int64 `json:"empty_descendant_count"`
	cleanupRef
	Version string    `json:"version"`
	PoolID  uuid.UUID `json:"pool_id"`
	Action  string    `json:"action"`
	Confirm bool      `json:"confirm"`
}

// Accept the live pool dialog and indexed batches. Each folder has its own transaction.
func (h *s3GatewayHandler) cleanupEmptyAction(c fiber.Ctx) error {
	o, err := h.cleanupAccess(c)
	if err != nil {
		return err
	}
	var r struct {
		emptyRequest
		Items []emptyRequest `json:"items"`
	}
	if len(c.Body()) > 65536 || c.Bind().Body(&r) != nil || !r.Confirm || r.Action != "hide" && r.Action != "trash" {
		return apperr.New(apperr.KindBadRequest, "Confirm a folder and action")
	}
	if r.Items != nil {
		return h.emptyBatch(c, o, r.Action, r.Items)
	}
	if !poolFolderID.MatchString(r.FileID) || r.FileID == "root" || r.Version == "" || (r.AccountID == uuid.Nil && (r.Action == "trash" || r.PoolID == uuid.Nil)) {
		return apperr.New(apperr.KindBadRequest, "Confirm a folder and action")
	}
	if err := h.changeEmpty(c.Context(), o, r.emptyRequest); err != nil {
		return err
	}
	return dtos.OK(c, cleanupResult{cleanupRef: r.cleanupRef, OK: true})
}

func (h *s3GatewayHandler) changeEmpty(parent context.Context, o cleanupOwner, r emptyRequest) error {
	ctx, cancel := context.WithTimeout(parent, poolGoogleTimeout)
	defer cancel()
	ph := poolHandler{app: h.app}
	var file connectors.CleanupFile
	var err error
	var src connectors.CleanupSource
	var epoch uuid.UUID
	if r.Action == "trash" {
		if err := h.app.DB.QueryRowContext(ctx, "SELECT category_epoch FROM storage_accounts WHERE workspace_id=$1 AND id=$2", o.ws, r.AccountID).Scan(&epoch); err != nil {
			return apperr.ErrForbidden
		}
		src, err = h.cleanupSource(ctx, o.ws, r.AccountID)
		if err != nil {
			return apperr.New(apperr.KindConflict, "Could not verify the Google Drive account")
		}
	}
	// Allow the connector's post-write verification to finish after a client disconnect.
	txCtx, finish := context.WithTimeout(context.WithoutCancel(ctx), cleanupActionTimeout)
	defer finish()
	err = ph.tx(txCtx, o.ws, o.user, func(tx *sql.Tx) error {
		if err := lockPoolFolder(ctx, tx, o.ws, r.FileID); err != nil {
			return err
		}
		var id uuid.UUID
		err := tx.QueryRowContext(ctx, "SELECT id FROM storage_pools WHERE workspace_id=$1 AND folder_id=$2", o.ws, r.FileID).Scan(&id)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if id != r.PoolID {
			return errPoolChanged
		}
		if id != uuid.Nil {
			if r.Action == "trash" {
				var allowed bool
				if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM storage_pool_members WHERE pool_id=$1 AND account_id=$2 AND role='owner' AND status='ok')`, id, r.AccountID).Scan(&allowed); err != nil {
					return err
				}
				if !allowed {
					return apperr.ErrForbidden
				}
			}
			// Stage the normal removal first. Roll it back if Google refuses.
			if err := disablePool(ctx, tx, o.ws, o.user, id, r.FileID); err != nil {
				return err
			}
		} else if r.Action == "hide" {
			var name string
			err := tx.QueryRowContext(ctx, `SELECT i.name FROM cleanup_items i JOIN cleanup_scans s USING(account_id)
 JOIN storage_accounts a ON a.id=s.account_id AND a.category_epoch=s.epoch
 WHERE a.workspace_id=$1 AND i.account_id=$2 AND i.file_id=$3 AND i.version=$4 AND i.scoped AND NOT i.trashed AND i.mime_type=$5`, o.ws, r.AccountID, r.FileID, r.Version, cleanupFolderMime).Scan(&name)
			if errors.Is(err, sql.ErrNoRows) {
				return errPoolChanged
			}
			if err != nil {
				return err
			}
			return hideFolder(ctx, tx, o.ws, o.user, r.FileID, poolAutoName(name))
		}
		if r.Action == "hide" {
			return nil
		}
		var other bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM storage_pools WHERE folder_id=$1)`, r.FileID).Scan(&other); err != nil {
			return err
		}
		if other {
			return apperr.New(apperr.KindConflict, "Another virtual drive uses this folder")
		}
		var account poolAccount
		account.ID, account.Epoch = r.AccountID, epoch
		if err := lockAccountsFrom(ctx, tx, o.ws, []poolAccount{account}, categorySources+" AND p.slug='google_drive'"); err != nil {
			return err
		}
		file, err = src.CleanupChange(ctx, connectors.CleanupChange{Action: "trash", ID: r.FileID, Version: r.Version, FolderOnly: true, Authorize: func(ctx context.Context) error { return ctx.Err() }})
		if errors.Is(err, connectors.ErrDenied) || errors.Is(err, connectors.ErrGoogleAccountDenied) {
			return apperr.New(apperr.KindForbidden, "Only the connected owner with Trash permission can move this folder")
		}
		if err != nil {
			code, msg := cleanupFailure(err)
			if code == "failed" {
				msg = "Google Drive could not verify that this folder is empty."
			}
			return apperr.New(apperr.KindConflict, "%s", msg)
		}
		return nil
	})
	if err != nil {
		return err
	}
	if file.Trashed {
		h.recordCleanup(ctx, o.ws, r.cleanupRef, file, false)
	}
	return nil
}

// A hidden folder can return to detection without creating a pool.
func (h *s3GatewayHandler) cleanupUnhide(c fiber.Ctx) error {
	o, err := h.cleanupAccess(c)
	if err != nil {
		return err
	}
	var item poolDisabledView
	if c.Bind().Body(&item) != nil || !poolFolderID.MatchString(item.FolderID) {
		return apperr.New(apperr.KindBadRequest, "Choose a hidden folder")
	}
	ctx := c.Context()
	ph := poolHandler{app: h.app}
	err = ph.tx(ctx, o.ws, o.user, func(tx *sql.Tx) error {
		if err := lockPoolFolder(ctx, tx, o.ws, item.FolderID); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `DELETE FROM storage_pool_disabled WHERE workspace_id=$1 AND folder_id=$2`, o.ws, item.FolderID)
		return err
	})
	if err != nil {
		return err
	}
	return dtos.OK(c, fiber.Map{"folder_id": item.FolderID})
}
