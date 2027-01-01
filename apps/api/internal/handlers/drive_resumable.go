package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"mime"
	"path"
	"strconv"
	"time"

	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func (h *s3GatewayHandler) RegisterDriveUploads(r *fiber.App, v1 fiber.Router, auth fiber.Handler) {
	const base = "/workspaces/:wsId/drive/:accountId/uploads"
	v1.Post(base, auth, h.driveUpload)
	v1.Get(base+"/:id", auth, h.driveUpload)
	v1.Put(base+"/:id/chunk", auth, h.driveUpload)
	v1.Delete(base+"/:id", auth, h.driveUpload)
	ctx, cancel := context.WithCancel(context.Background())
	r.Hooks().OnListen(func(fiber.ListenData) error {
		go func() {
			tick := time.NewTicker(15 * time.Minute)
			defer tick.Stop()
			for {
				select {
				case <-ctx.Done():
					return
				case <-tick.C:
					if err := h.sweepDriveUploads(ctx); err != nil {
						h.app.Logger.Warn("Drive upload cleanup failed", "error", err)
					}
				}
			}
		}()
		return nil
	})
	r.Hooks().OnPreShutdown(func() error { cancel(); return nil })
}

type driveUploadRow struct {
	connectors.DriveTransfer
	id, ws, account, user, lease uuid.UUID
	state, sealed                string
}

type driveUploadInput struct {
	Idempotency uuid.UUID `json:"idempotency_key"`
	Key         string    `json:"key"`
	Size        *int64    `json:"size"`
	MIME        string    `json:"mime_type"`
}

func (h *s3GatewayHandler) driveUpload(c fiber.Ctx) error {
	var u driveUploadRow
	var err error
	if u.user, err = currentUser(c); err != nil {
		return err
	}
	if u.ws, err = pathID(c, "wsId", "Invalid workspace"); err != nil {
		return err
	}
	if _, err = h.authorizeWorkspace(c, u.ws, u.user); err != nil {
		return err
	}
	if u.account, err = pathID(c, "accountId", "Invalid account"); err != nil {
		return err
	}
	ctx := c.Context()
	editor, err := h.driveEditor(ctx, u.ws, u.account)
	if err != nil {
		return err
	}
	minimum := connectors.DriveChunkMinimum(editor)
	if minimum == 0 {
		return c.Status(501).JSON(fiber.Map{"message": "Resumable upload unavailable"})
	}
	var in driveUploadInput
	var data []byte
	var offset int64
	if c.Method() == "POST" {
		if n := c.Request().Header.ContentLength(); n < 0 || n > 8192 {
			c.RequestCtx().SetConnectionClose()
			return apperr.New(apperr.KindBadRequest, "Invalid upload request length")
		}
		if json.Unmarshal(c.Body(), &in) != nil || in.Idempotency == uuid.Nil || in.Size == nil || *in.Size < 0 ||
			len(in.Key) > 4096 || !validDrivePath(in.Key) {
			return driveError(connectors.ErrInvalidPath)
		}
		if connectors.IsVirtualBlob(in.Key) {
			return driveError(connectors.ErrVirtualBlob)
		}
		if in.MIME == "" {
			in.MIME = "application/octet-stream"
		}
		if _, _, err = mime.ParseMediaType(in.MIME); err != nil || len(in.MIME) > 255 {
			return driveError(connectors.ErrInvalidPath)
		}
		if minimum == 5<<20 && *in.Size > 10000*(8<<20) {
			return c.Status(413).JSON(fiber.Map{"message": "Too many multipart parts"})
		}
		err = h.app.DB.QueryRowContext(ctx, `INSERT INTO drive_uploads(workspace_id,account_id,user_id,idempotency_key,key,file_name,mime_type,size,account_epoch)
   SELECT $1,$2,$3,$4,$5,$6,$7,$8,category_epoch FROM storage_accounts WHERE id=$2 AND workspace_id=$1
   ON CONFLICT (workspace_id,account_id,user_id,idempotency_key) DO NOTHING RETURNING id`, u.ws, u.account, u.user, in.Idempotency, in.Key, path.Base(in.Key), in.MIME, *in.Size).Scan(&u.id)
		if errors.Is(err, sql.ErrNoRows) {
			err = h.app.DB.QueryRowContext(ctx, `SELECT id FROM drive_uploads WHERE workspace_id=$1 AND account_id=$2 AND user_id=$3 AND idempotency_key=$4`, u.ws, u.account, u.user, in.Idempotency).Scan(&u.id)
		}
		if err != nil {
			return err
		}
	} else if u.id, err = pathID(c, "id", "Invalid upload"); err != nil {
		return err
	}
	if c.Method() == "PUT" {
		offset, err = strconv.ParseInt(c.Get("Upload-Offset"), 10, 64)
		if err != nil || offset < 0 {
			c.RequestCtx().SetConnectionClose()
			return apperr.New(apperr.KindBadRequest, "Invalid upload offset")
		}
		if data, err = readPoolChunk(c); err != nil {
			c.RequestCtx().SetConnectionClose()
			return apperr.New(apperr.KindBadRequest, "Invalid upload chunk")
		}
		// Check membership again after a slow request body.
		if _, err = h.authorizeWorkspace(c, u.ws, u.user); err != nil {
			return err
		}
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	if err = h.claimDriveUpload(ctx, &u, false); err != nil {
		return err
	}
	defer h.releaseDriveUpload(&u)
	if in.Size != nil && (u.Key != in.Key || u.Size != *in.Size || u.MIME != in.MIME) {
		return apperr.New(apperr.KindConflict, "Upload key reused with different file metadata")
	}
	if c.Method() == "PUT" && (offset != u.Sent || u.state != "active") {
		return c.Status(409).JSON(fiber.Map{"offset": u.Sent, "state": u.state})
	}
	if u.state == "active" {
		started := false
		switch c.Method() {
		case "DELETE":
			err = u.Stop(ctx, editor)
			if err == nil {
				u.state = "aborted"
			}
		case "POST":
			if u.Session == "" {
				if err = u.Start(ctx, editor); err == nil {
					started = true
					u.sealed, err = h.app.Repositories.StorageAccount.Box.Encrypt([]byte(u.Session))
					if err != nil {
						_ = u.Stop(ctx, editor)
					}
				}
			}
		case "GET":
			if g, ok := editor.(connectors.PoolUploadSource); ok && u.Session != "" && u.Size > 0 {
				var p connectors.PoolUploadProgress
				p, err = g.PoolUploadStatus(ctx, u.Session, u.Size)
				if err == nil {
					u.Sent = p.Offset
					if p.Done {
						u.state = "done"
					}
				}
				if errors.Is(err, connectors.ErrPoolSessionGone) {
					u.state = "aborted"
					err = nil
				}
			}
		case "PUT":
			n := int64(len(data))
			if u.Session == "" || n > u.Size-u.Sent || n < u.Size-u.Sent && (n < minimum || minimum == 256<<10 && n%minimum != 0) {
				return apperr.New(apperr.KindBadRequest, "Invalid chunk size")
			}
			err = u.Send(ctx, editor, data)
			if err == nil && u.Sent == u.Size {
				u.state = "done"
			}
		}
		if errors.Is(err, connectors.ErrReplaceable) {
			return c.Status(409).JSON(fiber.Map{"canReplace": true, "message": "Name already exists"})
		}
		if err != nil {
			return driveError(err)
		}
		if err = h.saveDriveUpload(ctx, &u); err != nil {
			if started {
				cleanup, stop := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
				defer stop()
				_ = u.Stop(cleanup, editor)
			}
			return err
		}
	}
	return c.JSON(fiber.Map{"id": u.id, "offset": u.Sent, "state": u.state, "min_chunk": minimum})
}

func (h *s3GatewayHandler) claimDriveUpload(ctx context.Context, u *driveUploadRow, stale bool) error {
	u.lease = uuid.New()
	var parts []byte
	err := h.app.DB.QueryRowContext(ctx, `UPDATE drive_uploads SET lease=$5,lease_until=now()+interval '3 minutes'
 WHERE id=$1 AND workspace_id=$2 AND account_id=$3 AND user_id=$4
 AND account_epoch=(SELECT category_epoch FROM storage_accounts WHERE id=$3 AND workspace_id=$2 AND status='active' AND deleted_at IS NULL)
 AND (lease_until IS NULL OR lease_until<=now()) AND (NOT $6 OR updated_at<now()-interval '24 hours')
 RETURNING key,mime_type,size,sent,state,provider_session,parts`, u.id, u.ws, u.account, u.user, u.lease, stale).
		Scan(&u.Key, &u.MIME, &u.Size, &u.Sent, &u.state, &u.sealed, &parts)
	if errors.Is(err, sql.ErrNoRows) {
		var exists bool
		err = h.app.DB.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM drive_uploads WHERE id=$1 AND workspace_id=$2 AND account_id=$3 AND user_id=$4
 AND account_epoch=(SELECT category_epoch FROM storage_accounts WHERE id=$3 AND workspace_id=$2 AND status='active' AND deleted_at IS NULL))`, u.id, u.ws, u.account, u.user).Scan(&exists)
		if err != nil {
			return err
		}
		if !exists {
			return apperr.ErrNotFound
		}
		return apperr.New(apperr.KindTooManyRequests, "Upload busy")
	}
	if err != nil {
		return err
	}
	if err = json.Unmarshal(parts, &u.Parts); err == nil && u.sealed != "" {
		var raw []byte
		raw, err = h.app.Repositories.StorageAccount.Box.Decrypt(u.sealed)
		u.Session = string(raw)
	}
	if err != nil {
		h.releaseDriveUpload(u)
	}
	return err
}

func (h *s3GatewayHandler) releaseDriveUpload(u *driveUploadRow) {
	if u.lease == uuid.Nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, _ = h.app.DB.ExecContext(ctx, "UPDATE drive_uploads SET lease=NULL,lease_until=NULL WHERE id=$1 AND lease=$2", u.id, u.lease)
}

func (h *s3GatewayHandler) saveDriveUpload(ctx context.Context, u *driveUploadRow) error {
	if u.state != "active" {
		u.sealed = ""
		u.Parts = []connectors.CompletedPart{}
	}
	parts, err := json.Marshal(u.Parts)
	if err != nil {
		return err
	}
	result, err := h.app.DB.ExecContext(ctx, `UPDATE drive_uploads SET sent=$3,state=$4,provider_session=$5,parts=$6,
 updated_at=now(),lease=NULL,lease_until=NULL WHERE id=$1 AND lease=$2`, u.id, u.lease, u.Sent, u.state, u.sealed, parts)
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil || n != 1 {
		return apperr.New(apperr.KindConflict, "Upload lease lost")
	}
	u.lease = uuid.Nil
	return nil
}

func (h *s3GatewayHandler) sweepDriveUploads(ctx context.Context) error {
	// Never send an old session credential to a reconnected account.
	if _, err := h.app.DB.ExecContext(ctx, `DELETE FROM drive_uploads d USING storage_accounts a
 WHERE d.account_id=a.id AND d.account_epoch<>a.category_epoch AND d.updated_at<now()-interval '24 hours'
 AND (d.lease_until IS NULL OR d.lease_until<=now())`); err != nil {
		return err
	}
	rows, err := h.app.DB.QueryContext(ctx, `SELECT id,workspace_id,account_id,user_id FROM drive_uploads
 WHERE updated_at<now()-interval '24 hours' AND (lease_until IS NULL OR lease_until<=now())
 AND EXISTS(SELECT FROM storage_accounts WHERE id=account_id AND status='active' AND deleted_at IS NULL) ORDER BY updated_at LIMIT 100`)
	if err != nil {
		return err
	}
	defer rows.Close()
	var batch []driveUploadRow
	for rows.Next() {
		var u driveUploadRow
		if err = rows.Scan(&u.id, &u.ws, &u.account, &u.user); err != nil {
			return err
		}
		batch = append(batch, u)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	for _, u := range batch {
		if err = h.claimDriveUpload(ctx, &u, true); err != nil {
			continue
		}
		if u.Session != "" {
			bounded, cancel := context.WithTimeout(ctx, 30*time.Second)
			editor, e := h.driveEditor(bounded, u.ws, u.account)
			if e == nil {
				e = u.Stop(bounded, editor)
			}
			cancel()
			if e != nil {
				_, err = h.app.DB.ExecContext(ctx, "UPDATE drive_uploads SET lease_until=now()+interval '1 hour' WHERE id=$1 AND lease=$2", u.id, u.lease)
				if err != nil {
					return err
				}
				continue
			}
		}
		if _, err = h.app.DB.ExecContext(ctx, "DELETE FROM drive_uploads WHERE id=$1 AND lease=$2", u.id, u.lease); err != nil {
			return err
		}
	}
	return nil
}
