package handlers

import (
	"context"
	"crypto/md5"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"io"
	"log/slog"
	"slices"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const (
	cleanupBatch         = 25
	cleanupActionTimeout = 90 * time.Second
	cleanupDeleteConfirm = "DELETE PERMANENTLY"
)

type cleanupTarget struct {
	cleanupRef
	Version string      `json:"version"`
	Keep    *cleanupRef `json:"keep"`
}

type cleanupResult struct {
	cleanupRef
	OK    bool         `json:"ok"`
	Code  string       `json:"code"`
	Error string       `json:"error"`
	Item  *cleanupItem `json:"item,omitempty"`
}

var (
	errCleanupKeep = errors.New("kept copy could not be verified")
	errCleanupBusy = errors.New("same content is being cleaned up")
	errCleanupPool = errors.New("folder belongs to a virtual drive")
)

func cleanupTargets(items []cleanupTarget) error {
	seen := map[cleanupRef]bool{}
	ids := map[string]bool{}
	for _, i := range items {
		if i.AccountID == uuid.Nil || !categoryDriveID.MatchString(i.FileID) || i.FileID == "root" || i.Version == "" || seen[i.cleanupRef] || ids[i.FileID] {
			return apperr.New(apperr.KindBadRequest, "Invalid or repeated item")
		}
		seen[i.cleanupRef], ids[i.FileID] = true, true
	}
	if len(items) == 0 || len(items) > cleanupBatch {
		return apperr.New(apperr.KindBadRequest, "Choose 1 to %d items", cleanupBatch)
	}
	for _, i := range items {
		// Compare file IDs alone: another account may name the same file.
		if i.Keep != nil && (i.Keep.AccountID == uuid.Nil || !categoryDriveID.MatchString(i.Keep.FileID) || ids[i.Keep.FileID]) {
			return apperr.New(apperr.KindBadRequest, "The copy to keep must not be selected")
		}
	}
	return nil
}

func (h *s3GatewayHandler) cleanupActions(c fiber.Ctx) error {
	o, err := h.cleanupAccess(c)
	if err != nil {
		return err
	}
	var body struct {
		Action   string          `json:"action"`
		Category string          `json:"category"`
		Confirm  bool            `json:"confirm"`
		Items    []cleanupTarget `json:"items"`
	}
	if len(c.Body()) > 64<<10 || c.Bind().Body(&body) != nil {
		return apperr.New(apperr.KindBadRequest, "Invalid cleanup request")
	}
	_, known := cleanupCategories[body.Category]
	duplicate := body.Category == "duplicate"
	if !body.Confirm || !known && !duplicate || body.Action != "trash" && body.Action != "restore" || (body.Action == "restore") != (body.Category == "trash") {
		return apperr.New(apperr.KindBadRequest, "Confirm a valid action for this category")
	}
	if err := cleanupTargets(body.Items); err != nil {
		return err
	}
	if slices.ContainsFunc(body.Items, func(i cleanupTarget) bool { return (i.Keep != nil) != duplicate }) {
		return apperr.New(apperr.KindBadRequest, "Choose the copy to keep for each duplicate")
	}
	return h.runCleanup(c, o, body.Action, body.Items)
}

// Permanent deletion follows the existing rule: organization owners only.
func (h *s3GatewayHandler) cleanupDelete(c fiber.Ctx) error {
	o, err := h.cleanupAccess(c, "owner")
	if err != nil {
		return err
	}
	var body struct {
		Confirm string          `json:"confirm"`
		Items   []cleanupTarget `json:"items"`
	}
	if len(c.Body()) > 64<<10 || c.Bind().Body(&body) != nil {
		return apperr.New(apperr.KindBadRequest, "Invalid cleanup request")
	}
	if body.Confirm != cleanupDeleteConfirm {
		return apperr.New(apperr.KindBadRequest, "Confirm permanent deletion by typing %s", cleanupDeleteConfirm)
	}
	if err := cleanupTargets(body.Items); err != nil {
		return err
	}
	return h.runCleanup(c, o, "delete", body.Items, "owner")
}

func (h *s3GatewayHandler) runCleanup(c fiber.Ctx, o cleanupOwner, action string, items []cleanupTarget, roles ...string) error {
	ctx, cancel := context.WithTimeout(c.Context(), cleanupActionTimeout)
	defer cancel()
	results := make([]cleanupResult, 0, len(items))
	for _, i := range items {
		r := cleanupResult{cleanupRef: i.cleanupRef}
		var file connectors.CleanupFile
		err := ctx.Err()
		if err == nil {
			file, err = h.cleanupOne(ctx, o, action, i, roles...)
		}
		r.OK = err == nil
		r.Code, r.Error = cleanupFailure(err)
		slog.Info("cleanup action", "workspace", o.ws, "user", o.user, "account", i.AccountID, "file", i.FileID, "action", action, "code", r.Code)
		r.Item = h.recordCleanup(ctx, o.ws, i.cleanupRef, file, r.OK && action == "delete" || errors.Is(err, connectors.ErrMissing))
		results = append(results, r)
	}
	return dtos.OK(c, results)
}

func (h *s3GatewayHandler) cleanupOne(ctx context.Context, o cleanupOwner, action string, i cleanupTarget, roles ...string) (connectors.CleanupFile, error) {
	src, err := h.cleanupSource(ctx, o.ws, i.AccountID)
	if err != nil {
		return connectors.CleanupFile{}, err
	}
	keep := func(context.Context) error { return nil }
	if i.Keep != nil {
		unlock, check, err := h.cleanupKeep(ctx, o, src, i)
		if err != nil {
			return connectors.CleanupFile{}, err
		}
		defer unlock()
		keep = check
	}
	return src.CleanupChange(ctx, connectors.CleanupChange{Action: action, ID: i.FileID, Version: i.Version, Authorize: func(ctx context.Context) error {
		if err := h.cleanupAuthorize(ctx, o, roles...); err != nil {
			return err
		}
		accounts, err := h.app.Repositories.StorageAccount.DriveAccounts(ctx, o.ws, &i.AccountID)
		if err != nil {
			return err
		}
		if len(accounts) != 1 {
			return connectors.ErrDenied
		}
		if action == "trash" {
			var pool bool
			if err := h.app.DB.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM storage_pools WHERE folder_id=$1)", i.FileID).Scan(&pool); err != nil {
				return err
			}
			if pool {
				return errCleanupPool
			}
		}
		return keep(ctx)
	}})
}

// cleanupKeep locks the content, then returns a check that the copy to keep is
// still there. Without the lock two requests could each trash the copy that
// the other one keeps.
func (h *s3GatewayHandler) cleanupKeep(ctx context.Context, o cleanupOwner, src connectors.CleanupSource, i cleanupTarget) (func(), func(context.Context) error, error) {
	target, err := src.CleanupInspect(ctx, i.FileID)
	if err != nil {
		return nil, nil, err
	}
	if target.MD5 == "" || target.Size == nil {
		return nil, nil, errCleanupKeep
	}
	inspect, err := h.cleanupKept(ctx, o.ws, *i.Keep, target)
	if errors.Is(err, context.DeadlineExceeded) {
		return nil, nil, err
	}
	if err != nil {
		return nil, nil, errCleanupKeep
	}
	unlock, locked, err := tryProviderLock(ctx, h.app.DB, "cleanup:"+target.MD5)
	if err != nil {
		return nil, nil, err
	}
	if !locked {
		return nil, nil, errCleanupBusy
	}
	return unlock, func(ctx context.Context) error {
		copy, err := inspect(ctx)
		if errors.Is(err, connectors.ErrGoogleQuota) || errors.Is(err, context.DeadlineExceeded) {
			return err
		}
		// A pool may delete its own file at any time.
		if err != nil || connectors.IsVirtualBlob(copy.Name) || copy.ID == target.ID || copy.Trashed || copy.Size == nil || *copy.Size != *target.Size || copy.MD5 != target.MD5 || copy.SHA256 != target.SHA256 && copy.SHA256 != "" {
			return errCleanupKeep
		}
		return nil
	}, nil
}

// cleanupKept returns a live read of the copy to keep. An S3 copy is named by
// its index key. Its content is read once here, later reads must find it unchanged.
func (h *s3GatewayHandler) cleanupKept(ctx context.Context, ws uuid.UUID, ref cleanupRef, target connectors.CleanupFile) (func(context.Context) (connectors.CleanupFile, error), error) {
	accounts, err := h.app.Repositories.StorageAccount.DriveAccounts(ctx, ws, &ref.AccountID)
	if err != nil {
		return nil, err
	}
	if len(accounts) != 1 || accounts[0].Provider.Protocol != "s3_compatible" {
		src, err := h.cleanupSource(ctx, ws, ref.AccountID)
		return func(ctx context.Context) (connectors.CleanupFile, error) { return src.CleanupInspect(ctx, ref.FileID) }, err
	}
	var path string
	if err := h.app.DB.QueryRowContext(ctx, "SELECT concat(entry->>'prefix',entry->>'name') FROM category_local_files WHERE account_id=$1 AND object_key=$2", ref.AccountID, ref.FileID).Scan(&path); err != nil {
		return nil, err
	}
	conn, err := h.driveConnector(ctx, accounts[0])
	if err != nil {
		return nil, err
	}
	proof, err := cleanupProof(ctx, conn, path, target)
	return func(ctx context.Context) (connectors.CleanupFile, error) {
		obj, err := conn.StatObject(ctx, path)
		if err == nil && (obj.ETag != proof.ETag || !obj.LastModified.Equal(proof.LastModified)) {
			err = errCleanupKeep
		}
		return connectors.CleanupFile{ID: ref.FileID, Name: path, Size: &obj.Size, MD5: target.MD5}, err
	}, err
}

// cleanupProof hashes the bytes of an S3 object: an ETag only looks like a
// checksum. The ETags of multipart and encrypted objects never match.
func cleanupProof(ctx context.Context, conn connectors.Connector, path string, target connectors.CleanupFile) (connectors.Object, error) {
	body, obj, err := conn.GetObject(ctx, path)
	if err != nil {
		return obj, err
	}
	defer body.Close()
	if obj.Size != *target.Size || objectMD5("s3_compatible", obj.ETag) != target.MD5 {
		return obj, errCleanupKeep
	}
	sum, sha := md5.New(), sha256.New()
	// shortcut: fails if the read outlasts the deadline, use stored SHA-256 checksums if large copies matter.
	n, err := io.Copy(io.MultiWriter(sum, sha), body)
	if err != nil {
		return obj, err
	}
	if n != obj.Size || hex.EncodeToString(sum.Sum(nil)) != target.MD5 || target.SHA256 != "" && hex.EncodeToString(sha.Sum(nil)) != target.SHA256 {
		return obj, errCleanupKeep
	}
	return obj, nil
}

// recordCleanup brings the stored row in line with what Google returned. The
// provider already changed, so a failure here only leaves a stale row, which
// the version check rejects later.
func (h *s3GatewayHandler) recordCleanup(parent context.Context, ws uuid.UUID, ref cleanupRef, file connectors.CleanupFile, gone bool) *cleanupItem {
	if file.ID == "" && !gone {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(parent), 5*time.Second)
	defer cancel()
	tx, err := h.app.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil
	}
	defer tx.Rollback()
	var generation uuid.UUID
	if err = tx.QueryRowContext(ctx, `SELECT s.generation FROM cleanup_scans s JOIN storage_accounts a ON a.id=s.account_id AND a.category_epoch=s.epoch
 WHERE s.account_id=$1 AND a.workspace_id=$2 FOR UPDATE OF s`, ref.AccountID, ws).Scan(&generation); err != nil {
		return nil
	}
	if gone {
		_, err = tx.ExecContext(ctx, "DELETE FROM cleanup_items WHERE account_id=$1 AND file_id=$2", ref.AccountID, ref.FileID)
	} else {
		// The connector proved the scope of every file it returns.
		err = saveCleanupFiles(ctx, tx, ref.AccountID, generation, []connectors.CleanupFile{file}, true)
	}
	if err != nil || tx.Commit() != nil || gone {
		if err != nil {
			slog.Warn("cleanup row not updated", "error", err)
		}
		return nil
	}
	var items []cleanupItem
	err = h.cleanupRead(ctx, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, cleanupOwned+`, page AS (SELECT owned.*,0::bigint AS rank FROM owned WHERE file_id=$3)`+cleanupRows, ws, ref.AccountID, ref.FileID)
		if err == nil {
			items, err = scanCleanupItems(rows)
		}
		return err
	})
	if err != nil || len(items) != 1 {
		return nil
	}
	return &items[0]
}

func cleanupFailure(err error) (string, string) {
	if err == nil {
		return "", ""
	}
	for _, f := range []struct {
		err        error
		code, text string
	}{
		{connectors.ErrUnconfirmed, "unverified", "Google did not confirm the change. Reload before trying again."},
		{connectors.ErrCleanupChanged, "changed", "This file changed since you reviewed it. Check it again."},
		{connectors.ErrFolderNotEmpty, "not_empty", "This folder is not empty."},
		{connectors.ErrShortcutValid, "not_broken", "This shortcut still opens."},
		{connectors.ErrParentTrashed, "parent_trashed", "This item is inside a trashed folder. Restore the folder first."},
		{connectors.ErrCleanupState, "not_trashed", "The Trash state of this item changed. Reload and check it again."},
		{errCleanupKeep, "keep_invalid", "The copy to keep could not be verified, so nothing was moved."},
		{errCleanupBusy, "busy", "Another request is cleaning up the same content. Try again shortly."},
		{errCleanupPool, "in_pool", "This folder is used by a virtual drive."},
		{connectors.ErrGoogleQuota, "quota", "Google Drive is limiting requests. Try again later."},
		{connectors.ErrCollision, "collision", "A file with this name exists in the folder, or an upload is running there."},
		{connectors.ErrMissing, "missing", "This file no longer exists in this account."},
		{connectors.ErrDenied, "denied", "This account may not change this file."},
		{context.DeadlineExceeded, "timeout", "Not processed in time. Nothing was changed."},
		{context.Canceled, "timeout", "Not processed in time. Nothing was changed."},
	} {
		if errors.Is(err, f.err) {
			return f.code, f.text
		}
	}
	if status, _ := apperr.From(err); status == 403 || status == 404 {
		return "denied", "You no longer have access to this account."
	}
	return "failed", "Google Drive could not complete the change."
}
