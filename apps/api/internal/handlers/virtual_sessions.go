package handlers

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"mime"
	"path"
	"strconv"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type virtualSession struct {
	ID      uuid.UUID `json:"id"`
	Key     string    `json:"key"`
	Size    int64     `json:"size"`
	Sent    int64     `json:"offset"`
	State   string    `json:"state"`
	Replace bool      `json:"replace"`
	upload  string
	lease   uuid.UUID
	parts   []connectors.CompletedPart
}

const sessionFields = "id,key,size,sent,state,replace_existing,upload_id,parts"

func (s *virtualSession) read(row *sql.Row) error {
	var parts []byte
	if err := row.Scan(&s.ID, &s.Key, &s.Size, &s.Sent, &s.State, &s.Replace, &s.upload, &parts); err != nil {
		return err
	}
	return json.Unmarshal(parts, &s.parts)
}

// Checkpoint inside the engine transaction. A canceled or expired writer cannot publish.
func (s *virtualSession) save(ctx context.Context, tx *sql.Tx, state string) error {
	parts, err := json.Marshal(s.parts)
	if err != nil {
		return err
	}
	return virtualLinked(tx.ExecContext(ctx, `UPDATE virtual_upload_sessions SET sent=$3,parts=$4,state=$5,updated_at=now(),
 lease=CASE WHEN $6 THEN lease END,lease_until=CASE WHEN $6 THEN lease_until END
 WHERE id=$1 AND lease=$2 AND state='uploading'`, s.ID, s.lease, s.Sent, parts, state, state == "uploading" && s.Sent == s.Size))
}

func (h *virtualAPI) startSession(c fiber.Ctx) error {
	conn, err := h.pool(c, true)
	if err != nil {
		return err
	}
	user, err := currentUser(c)
	if err != nil {
		return err
	}
	var in struct {
		Token   uuid.UUID `json:"idempotency_key"`
		Key     string
		Size    *int64
		Replace bool
	}
	if len(c.Body()) > 8192 || json.Unmarshal(c.Body(), &in) != nil || in.Token == uuid.Nil ||
		in.Size == nil || *in.Size < 0 || *in.Size > 10000<<20 ||
		!validDrivePath(in.Key) || virtualKey(in.Key) != nil {
		return badVirtual("Invalid file, upload id or size (maximum 10000 MiB)")
	}
	e, ok := conn.(*virtualEngine)
	if !ok {
		return virtualError(connectors.ErrNotSupported)
	}
	ctx := c.Context()
	var s virtualSession
	lookup := func() error {
		return s.read(h.app.DB.QueryRowContext(ctx, "SELECT "+sessionFields+` FROM virtual_upload_sessions
 WHERE workspace_id=$1 AND pool_id=$2 AND user_id=$3 AND idempotency_key=$4`, e.ws, e.pool, user, in.Token))
	}
	err = lookup()
	if errors.Is(err, sql.ErrNoRows) {
		info, createErr := e.CreateMultipartUpload(ctx, in.Key, mime.TypeByExtension(path.Ext(in.Key)))
		if createErr != nil {
			return virtualError(createErr)
		}
		err = s.read(h.app.DB.QueryRowContext(ctx, `INSERT INTO virtual_upload_sessions
 (workspace_id,pool_id,user_id,idempotency_key,key,upload_id,size,replace_existing)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING `+sessionFields, e.ws, e.pool, user, in.Token, in.Key, info.UploadID, *in.Size, in.Replace))
		if errors.Is(err, sql.ErrNoRows) {
			_ = e.AbortMultipartUpload(ctx, in.Key, info.UploadID)
			err = lookup()
		}
	}
	if err != nil {
		return err
	}
	if s.Key != in.Key || s.Size != *in.Size {
		return badVirtual("Upload id already used for another file")
	}
	if in.Replace && !s.Replace && s.State == "uploading" && s.Sent == s.Size {
		if _, err = h.app.DB.ExecContext(ctx, "UPDATE virtual_upload_sessions SET replace_existing=true WHERE id=$1", s.ID); err != nil {
			return err
		}
		s.Replace = true
	}
	return dtos.OK(c, s)
}

func (h *virtualAPI) session(c fiber.Ctx) error {
	conn, err := h.pool(c, true)
	if err != nil {
		return err
	}
	user, err := currentUser(c)
	if err != nil {
		return err
	}
	id, err := pathID(c, "id", "Invalid upload id")
	if err != nil {
		return err
	}
	engine, ok := conn.(*virtualEngine)
	if !ok {
		return virtualError(connectors.ErrNotSupported)
	}
	e := *engine
	ctx, cancel := context.WithTimeout(c.Context(), poolUploadTimeout)
	defer cancel()
	var s virtualSession
	err = s.read(h.app.DB.QueryRowContext(ctx, "SELECT "+sessionFields+` FROM virtual_upload_sessions
 WHERE workspace_id=$1 AND pool_id=$2 AND user_id=$3 AND id=$4`, e.ws, e.pool, user, id))
	if errors.Is(err, sql.ErrNoRows) {
		return apperr.ErrNotFound
	}
	if err != nil {
		return err
	}
	if c.Method() == fiber.MethodGet {
		return dtos.OK(c, s)
	}
	abort := c.Method() == fiber.MethodDelete
	if s.State != "uploading" {
		if abort {
			return dtos.OK(c, s)
		}
		return c.Status(409).JSON(fiber.Map{"code": "offset_mismatch", "data": s})
	}
	n := int64(c.Request().Header.ContentLength())
	if !abort {
		offset, err := strconv.ParseInt(c.Get("Upload-Offset"), 10, 64)
		if err != nil || offset < 0 {
			return badVirtual("Invalid Upload-Offset")
		}
		if offset != s.Sent {
			return c.Status(409).JSON(fiber.Map{"code": "offset_mismatch", "data": s})
		}
		if n > poolChunkMax {
			return c.SendStatus(413)
		}
		// Keep every file within the engine limit of 10,000 parts.
		if n < 0 || n > s.Size-s.Sent || (n < s.Size-s.Sent && n < 1<<20) {
			return badVirtual("Invalid chunk length")
		}
	}
	// DELETE can revoke a writer. Its transaction must still own the lease to commit.
	s.lease = uuid.New()
	result, err := h.app.DB.ExecContext(ctx, `UPDATE virtual_upload_sessions SET lease=$2,lease_until=now()+make_interval(secs=>$5)
 WHERE id=$1 AND state='uploading' AND ($3 OR (sent=$4 AND (lease_until IS NULL OR lease_until<now())))`, id, s.lease, abort, s.Sent, (poolUploadTimeout + 30*time.Second).Seconds())
	if err != nil {
		return err
	}
	if rows, err := result.RowsAffected(); err != nil {
		return err
	} else if rows == 0 {
		return c.SendStatus(423)
	}
	e.session = &s
	if abort {
		err = e.AbortMultipartUpload(ctx, s.Key, s.upload)
		s.State = "canceled"
	} else {
		err = s.chunk(ctx, c, &e, n)
	}
	if err != nil {
		release, stop := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer stop()
		_, _ = h.app.DB.ExecContext(release, "UPDATE virtual_upload_sessions SET lease=NULL,lease_until=NULL WHERE id=$1 AND lease=$2", id, s.lease)
		if errors.Is(err, connectors.ErrCollision) {
			return c.Status(409).JSON(fiber.Map{"message": "A file with this name already exists", "canReplace": true})
		}
		return virtualError(err)
	}
	return dtos.OK(c, s)
}

func (s *virtualSession) chunk(ctx context.Context, c fiber.Ctx, e *virtualEngine, n int64) error {
	if n > 0 || len(s.parts) == 0 {
		body, err := readPoolChunk(c)
		if err != nil {
			return err
		}
		r := bytes.NewReader(body)
		if _, err := e.UploadPart(ctx, s.Key, s.upload, len(s.parts)+1, r, n); err != nil {
			return err
		}
	}
	if s.Sent == s.Size {
		if _, err := e.CompleteMultipartUpload(ctx, s.Key, s.upload, s.parts); err != nil {
			return err
		}
		s.State = "completed"
	}
	return nil
}
