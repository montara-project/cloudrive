package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"log/slog"
	"slices"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func (h *poolMediaHandler) parseJSON(c fiber.Ctx, dst any) error {
	if len(c.Body()) > 16384 || json.Unmarshal(c.Body(), dst) != nil {
		return apperr.New(apperr.KindBadRequest, "Invalid request body")
	}
	return nil
}

// syncCache best-effort expires affected folder listings and updates/removes
// single rows after a confirmed Google write. Failures are logged and never
// surface as errors so callers never retry a succeeded mutation.
func (h *poolMediaHandler) syncCache(ctx context.Context, ws, user, poolID uuid.UUID, folders []string, update func(*sql.Tx) error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	err := h.pools.tx(ctx, ws, user, func(tx *sql.Tx) error {
		if update != nil {
			if err := update(tx); err != nil {
				return err
			}
		}
		if len(folders) > 0 {
			if _, err := tx.ExecContext(ctx, `UPDATE storage_pool_folders SET scanned_at='epoch' WHERE pool_id=$1 AND folder_id=ANY($2::text[])`, poolID, folders); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		slog.Warn("pool media cache sync failed", "pool_id", poolID, "error", err)
	}
}

func (h *poolMediaHandler) CreateFolder(c fiber.Ctx) error {
	h.setHeaders(c)
	ws, user, poolID, err := h.pools.poolScope(c)
	if err != nil {
		return err
	}
	var req struct {
		FolderID string `json:"folder_id"`
		Name     string `json:"name"`
	}
	if err := h.parseJSON(c, &req); err != nil {
		return err
	}
	name, err := parsePoolItemName(req.Name)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolTimeout)
	defer cancel()
	pool, checks, folder, err := h.verifyScope(ctx, ws, user, poolID, req.FolderID, true)
	if err != nil {
		return err
	}
	candidates := h.orderedChecks(pool, checks)
	if len(candidates) == 0 {
		return apperr.New(apperr.KindBadGateway, "No pool account can access this folder right now")
	}
	var chosen connectors.PoolMediaSource
	var chosenID uuid.UUID
	var lastErr error
	denied := false
	for _, cand := range candidates {
		src, err := h.openMedia(cand.check)
		if err != nil {
			lastErr = err
			continue
		}
		f, _, err := verifyPoolMediaChain(ctx, src, pool.FolderID, folder)
		if err != nil {
			if s := poolErrorStatus(err); s == "denied" || s == "missing" {
				if s == "denied" {
					denied = true
				}
				continue
			}
			lastErr = err
			continue
		}
		if !f.CanAddChildren {
			denied = true
			continue
		}
		chosen, chosenID = src, cand.check.account.ID
		break
	}
	if chosen == nil {
		if lastErr != nil {
			return h.poolMediaErr(lastErr)
		}
		if denied {
			return apperr.ErrForbidden
		}
		return apperr.New(apperr.KindNotFound, "Folder not found in this pool")
	}
	// Single write call — never auto-retry.
	created, err := chosen.PoolMediaCreateFolder(ctx, folder, name)
	if err != nil {
		return h.poolMediaErr(err)
	}
	h.syncCache(ctx, ws, user, poolID, []string{folder}, nil)
	return dtos.Created(c, fiber.Map{
		"id":         created.ID,
		"name":       created.Name,
		"parent_id":  folder,
		"mime_type":  created.MimeType,
		"is_folder":  true,
		"account_id": chosenID,
	}, "Folder created")
}

func (h *poolMediaHandler) Update(c fiber.Ctx) error {
	h.setHeaders(c)
	ws, user, poolID, err := h.pools.poolScope(c)
	if err != nil {
		return err
	}
	fileID, err := parsePoolItemID(c.Params("fileId"), "file id")
	if err != nil {
		return err
	}
	var req struct {
		FolderID      string  `json:"folder_id"`
		Name          *string `json:"name"`
		DestinationID *string `json:"destination_id"`
	}
	if err := h.parseJSON(c, &req); err != nil {
		return err
	}
	hasName := req.Name != nil
	hasDest := req.DestinationID != nil
	if hasName == hasDest {
		return apperr.New(apperr.KindBadRequest, "Provide either name or destination_id")
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolTimeout)
	defer cancel()
	pool, checks, folder, err := h.verifyScope(ctx, ws, user, poolID, req.FolderID, true)
	if err != nil {
		return err
	}
	if fileID == pool.FolderID {
		return apperr.New(apperr.KindBadRequest, "The pool root folder cannot be modified here")
	}

	if hasName {
		name, err := parsePoolItemName(*req.Name)
		if err != nil {
			return err
		}
		selected, err := h.selectItem(ctx, pool, checks, folder, fileID, func(_ connectors.PoolMediaItem, item connectors.PoolMediaItem) error {
			if !item.CanRename {
				return connectors.ErrDenied
			}
			return nil
		})
		if err != nil {
			return err
		}
		// Single write call — never auto-retry.
		updated, err := selected.source.PoolMediaRename(ctx, folder, fileID, name)
		if err != nil {
			return h.poolMediaErr(err)
		}
		h.syncCache(ctx, ws, user, poolID, []string{folder}, func(tx *sql.Tx) error {
			_, err := tx.ExecContext(ctx, `UPDATE storage_pool_files SET name=$3 WHERE pool_id=$1 AND file_id=$2`, poolID, fileID, updated.Name)
			return err
		})
		return dtos.OK(c, fiber.Map{
			"id":         updated.ID,
			"name":       updated.Name,
			"parent_id":  folder,
			"mime_type":  updated.MimeType,
			"is_folder":  updated.Folder,
			"account_id": selected.check.account.ID,
		})
	}

	destID, err := parsePoolItemID(*req.DestinationID, "destination_id")
	if err != nil {
		return err
	}
	if destID == folder {
		return apperr.New(apperr.KindBadRequest, "Choose a different destination folder")
	}
	if destID == fileID {
		return apperr.New(apperr.KindBadRequest, "A folder cannot be moved into itself")
	}
	candidates := h.orderedChecks(pool, checks)
	if len(candidates) == 0 {
		return apperr.New(apperr.KindBadGateway, "No pool account can access this folder right now")
	}
	var chosen poolActingCandidate
	var lastErr error
	denied := false
	for _, cand := range candidates {
		src, err := h.openMedia(cand.check)
		if err != nil {
			lastErr = err
			continue
		}
		_, _, err = verifyPoolMediaChain(ctx, src, pool.FolderID, folder)
		if err != nil {
			if s := poolErrorStatus(err); s == "denied" || s == "missing" {
				if s == "denied" {
					denied = true
				}
				continue
			}
			lastErr = err
			continue
		}
		item, err := src.PoolMediaStat(ctx, fileID)
		if err != nil {
			if s := poolErrorStatus(err); s == "denied" || s == "missing" {
				if s == "denied" {
					denied = true
				}
				continue
			}
			lastErr = err
			continue
		}
		if item.ParentID != folder {
			continue
		}
		if !item.CanMoveItemWithinDrive {
			denied = true
			continue
		}
		dest, destChain, err := verifyPoolMediaChain(ctx, src, pool.FolderID, destID)
		if err != nil {
			if s := poolErrorStatus(err); s == "denied" || s == "missing" {
				if s == "denied" {
					denied = true
				}
				continue
			}
			lastErr = err
			continue
		}
		if slices.Contains(destChain, fileID) {
			return apperr.New(apperr.KindBadRequest, "A folder cannot be moved into its own subfolder")
		}
		if !dest.CanAddChildren {
			denied = true
			continue
		}
		chosen = poolActingCandidate{check: cand.check, source: src, item: item, role: cand.role}
		break
	}
	if chosen.source == nil {
		if lastErr != nil {
			return h.poolMediaErr(lastErr)
		}
		if denied {
			return apperr.ErrForbidden
		}
		return apperr.New(apperr.KindNotFound, "File or destination folder not found in this pool")
	}
	// Single write call — never auto-retry.
	updated, err := chosen.source.PoolMediaMove(ctx, fileID, folder, destID)
	if err != nil {
		return h.poolMediaErr(err)
	}
	h.syncCache(ctx, ws, user, poolID, []string{folder, destID}, func(tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, `UPDATE storage_pool_files SET parent_id=$3 WHERE pool_id=$1 AND file_id=$2`, poolID, fileID, destID)
		return err
	})
	return dtos.OK(c, fiber.Map{
		"id":         updated.ID,
		"name":       updated.Name,
		"parent_id":  destID,
		"mime_type":  updated.MimeType,
		"is_folder":  updated.Folder,
		"account_id": chosen.check.account.ID,
	})
}

func (h *poolMediaHandler) Trash(c fiber.Ctx) error {
	h.setHeaders(c)
	ws, user, poolID, err := h.pools.poolScope(c)
	if err != nil {
		return err
	}
	fileID, err := parsePoolItemID(c.Params("fileId"), "file id")
	if err != nil {
		return err
	}
	var req struct {
		FolderID string `json:"folder_id"`
		Confirm  string `json:"confirm"`
	}
	if err := h.parseJSON(c, &req); err != nil {
		return err
	}
	if req.Confirm != fileID {
		return apperr.New(apperr.KindBadRequest, "Confirm trash by sending the exact file id")
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolTimeout)
	defer cancel()
	pool, checks, folder, err := h.verifyScope(ctx, ws, user, poolID, req.FolderID, true)
	if err != nil {
		return err
	}
	if fileID == pool.FolderID {
		return apperr.New(apperr.KindBadRequest, "The pool root folder cannot be trashed")
	}
	selected, err := h.selectItem(ctx, pool, checks, folder, fileID, func(_ connectors.PoolMediaItem, item connectors.PoolMediaItem) error {
		if !item.CanTrash {
			return connectors.ErrDenied
		}
		return nil
	})
	if err != nil {
		return err
	}
	// Single reversible write call — never auto-retry.
	if err := selected.source.PoolMediaTrash(ctx, folder, fileID); err != nil {
		return h.poolMediaErr(err)
	}
	h.syncCache(ctx, ws, user, poolID, []string{folder}, func(tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, `DELETE FROM storage_pool_files WHERE pool_id=$1 AND file_id=$2`, poolID, fileID)
		return err
	})
	return dtos.OK(c, fiber.Map{
		"id":         fileID,
		"parent_id":  folder,
		"trashed":    true,
		"account_id": selected.check.account.ID,
	})
}
