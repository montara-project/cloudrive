package handlers

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"strconv"
	"strings"
	"time"

	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/lib/secretbox"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const (
	poolUploadTimeout = 90 * time.Second
	// Google needs multiples of 256 KiB for every chunk but the last one.
	poolChunkUnit = 256 << 10
	// Clients may send less or more than the default, up to the maximum.
	poolChunkSize     = 4 << 20
	poolChunkMax      = 8 << 20
	maxPoolUploadSize = 5 << 40
)

// poolUploadGate is the pool side of an upload: access, accounts, history.
type poolUploadGate interface {
	Scope(c fiber.Ctx) (ws, user, pool uuid.UUID, err error)
	Candidates(ctx context.Context, ws, user, pool uuid.UUID, folder string) (poolUploadTargets, error)
	// Account returns errPoolAccountStale once the account must not be used.
	Account(ctx context.Context, ws, user, pool, account, epoch uuid.UUID) (connectors.PoolUploadSource, error)
	Record(ctx context.Context, tx *sql.Tx, e poolUploadEvent) error
}

type poolUploadTargets struct {
	Folder   string
	Accounts []poolUploadAccount
	Routing  poolRouting
	// Partial means some members could not be checked now, so an empty or
	// full list is not a final answer.
	Partial bool
}

type poolUploads struct {
	db   *sql.DB
	box  *secretbox.SecretBox
	gate poolUploadGate
	// links is set for uploads that visitors send through an upload link.
	links *uploadLinks
}

func (h *poolUploads) seal(b []byte) (string, error)   { return h.box.Encrypt(b) }
func (h *poolUploads) unseal(s string) ([]byte, error) { return h.box.Decrypt(s) }

// publicFile is the Drive file this upload did, or may, have created.
func (u *poolUpload) publicFile() string {
	if u.State == "completed" || u.Reason == "verification_failed" || u.Reason == "unconfirmed" {
		return u.FileID
	}
	return ""
}

func (u *poolUpload) view() fiber.Map {
	v := fiber.Map{"id": u.ID, "pool_id": u.Pool, "folder_id": u.Folder, "name": u.Name, "size": u.Size, "mime_type": u.Mime,
		"state": u.State, "offset": u.Sent, "chunk_size": poolChunkSize, "max_chunk_size": poolChunkMax, "account_id": u.Account, "account_name": u.AccountName, "account_email": u.Email,
		"failovers": u.Failovers, "file_id": nil, "reason": "", "created_at": u.CreatedAt, "updated_at": u.UpdatedAt, "finished_at": nil}
	if id := u.publicFile(); id != "" {
		v["file_id"] = id
	}
	if u.State != "uploading" {
		v["reason"] = u.Reason
	}
	if u.FinishedAt.Valid {
		v["finished_at"] = u.FinishedAt.Time
	}
	return v
}

func poolUploadFail(c fiber.Ctx, status int, code, message string, u *poolUpload) error {
	body := fiber.Map{"code": code, "message": message}
	if u != nil {
		body["data"] = u.view()
	}
	switch code {
	case "busy":
		c.Set(fiber.HeaderRetryAfter, "1")
	case "provider_busy":
		poolUploadStats.add(&poolUploadStats.google)
		c.Set(fiber.HeaderRetryAfter, "10")
	}
	return c.Status(status).JSON(body)
}

// respond never includes provider text: it can contain the session URI.
func (h *poolUploads) respond(c fiber.Ctx, u *poolUpload, status int, err error) error {
	if err == nil {
		if status == 201 && u.State == "failed" && u.Reason == "no_capacity" {
			return poolUploadFail(c, 507, "no_capacity", "No account in this pool has enough free space", u)
		}
		return c.Status(status).JSON(fiber.Map{"data": u.view()})
	}
	if errors.Is(err, errPoolUploadBusy) {
		return poolUploadFail(c, 409, "busy", "Another request for this upload is still running", u)
	}
	// Report the stored state: the request may have failed half way.
	if u.ID != uuid.Nil {
		if fresh, e := h.load(c.Context(), u.workspace, u.User, u.Pool, u.ID); e == nil {
			u = fresh
		}
	}
	if errors.Is(err, connectors.ErrGoogleQuota) {
		return poolUploadFail(c, 429, "provider_busy", "Google is limiting requests. Try again shortly.", u)
	}
	var known *apperr.Error
	if errors.As(err, &known) && known.Status() < 500 {
		return known
	}
	// Only the type: provider text may quote private URLs.
	slog.Warn("pool upload interrupted", "upload", u.ID, "unclear", errors.Is(err, connectors.ErrPoolUploadUnclear), "error_type", fmt.Sprintf("%T", err))
	return poolUploadFail(c, 502, "provider_error", "Google did not confirm the request. Try again.", u)
}

type poolUploadInput struct {
	Key    uuid.UUID `json:"idempotency_key"`
	Name   string    `json:"name"`
	Size   *int64    `json:"size"`
	Mime   string    `json:"mime_type"`
	Folder string    `json:"folder_id"`
}

func (in *poolUploadInput) valid() bool {
	// A Google type would convert the upload into a native document.
	kind, _, err := mime.ParseMediaType(in.Mime)
	if err != nil || len(kind) > 255 || strings.HasPrefix(kind, "application/vnd.google-apps") {
		kind = "application/octet-stream"
	}
	in.Mime = kind
	return in.Key != uuid.Nil && in.Size != nil && *in.Size >= 0 && *in.Size <= maxPoolUploadSize &&
		len(in.Name) <= 1024 && validDrivePath(in.Name) && !strings.Contains(in.Name, "/") && len(in.Folder) <= 256
}

func (h *poolUploads) Create(c fiber.Ctx) error {
	ws, user, pool, err := h.gate.Scope(c)
	if err != nil {
		return err
	}
	var in poolUploadInput
	if len(c.Body()) > 8192 || json.Unmarshal(c.Body(), &in) != nil || !in.valid() {
		return poolUploadFail(c, 400, "invalid_request", "Invalid file name, size or folder", nil)
	}
	return h.start(c, ws, user, pool, in)
}

// start runs a checked request. Upload links call it with their own scope.
func (h *poolUploads) start(c fiber.Ctx, ws, user, pool uuid.UUID, in poolUploadInput) error {
	raw, _ := json.Marshal([]any{in.Name, *in.Size, in.Mime, in.Folder})
	sum := sha256.Sum256(raw)
	ctx, cancel := context.WithTimeout(c.Context(), poolUploadTimeout)
	defer cancel()
	u := &poolUpload{Pool: pool, User: user, Key: in.Key, Hash: sum[:], Name: in.Name, Size: *in.Size, Mime: in.Mime, State: "uploading", workspace: ws}
	if old, err := h.find(ctx, u); err != nil || old != nil {
		return h.replay(c, ctx, u, old, err)
	}
	checked, err := h.now(ctx)
	if err != nil {
		return err
	}
	targets, err := h.gate.Candidates(ctx, ws, user, pool, in.Folder)
	if err != nil {
		return h.respondNew(c, err)
	}
	if len(targets.Accounts) == 0 {
		if targets.Partial {
			return h.respondNew(c, connectors.ErrGoogleQuota)
		}
		return poolUploadFail(c, 409, "no_eligible_account", "No account in this pool can add files to this folder", nil)
	}
	u.Folder = targets.Folder
	taken, err := targets.Accounts[0].Source.PoolUploadNameTaken(ctx, u.Folder, u.Name)
	if err != nil {
		return h.respondNew(c, err)
	}
	var created bool
	if !taken {
		created, err = h.insert(ctx, u, checked)
		taken = errors.Is(err, errPoolNameTaken)
	}
	if taken {
		return poolUploadFail(c, 409, "name_exists", "A file with this name already exists or is being uploaded", nil)
	}
	if err != nil {
		return err
	}
	if !created { // the same request ran in parallel
		old, err := h.find(ctx, u)
		return h.replay(c, ctx, u, old, err)
	}
	defer h.release(ctx, u)
	return h.respond(c, u, 201, h.place(ctx, u, targets, checked))
}

// respondNew answers before a row exists, so there is no upload to return.
func (h *poolUploads) respondNew(c fiber.Ctx, err error) error {
	var known *apperr.Error
	switch {
	case errors.As(err, &known):
		return known
	case errors.Is(err, connectors.ErrGoogleQuota):
		return poolUploadFail(c, 429, "provider_busy", "Google is limiting requests. Try again shortly.", nil)
	}
	return poolUploadFail(c, 502, "provider_error", "Google did not confirm the request. Try again.", nil)
}

func (h *poolUploads) replay(c fiber.Ctx, ctx context.Context, u, old *poolUpload, err error) error {
	if err != nil {
		return err
	}
	if old == nil {
		return poolUploadFail(c, 409, "busy", "Another request for this upload is still running", nil)
	}
	if !bytes.Equal(old.Hash, u.Hash) {
		return poolUploadFail(c, 409, "idempotency_mismatch", "This upload key was used for another file", nil)
	}
	if old.State != "uploading" || old.Session != "" {
		return h.respond(c, old, 200, nil)
	}
	// The first request stopped before it had a session.
	next, err := h.claim(ctx, old)
	if err != nil {
		return h.respond(c, old, 200, err)
	}
	defer h.release(ctx, next)
	if next.Session != "" {
		return h.respond(c, next, 200, nil)
	}
	return h.respond(c, next, 200, h.relocate(ctx, next))
}

func (h *poolUploads) find(ctx context.Context, u *poolUpload) (*poolUpload, error) {
	old, err := scanPoolUpload(h.db.QueryRowContext(ctx, `SELECT `+poolUploadColumns+` FROM storage_pool_uploads WHERE pool_id=$1 AND user_id=$2 AND idempotency_key=$3
 AND EXISTS(SELECT FROM storage_pools p WHERE p.id=pool_id AND p.workspace_id=$4)`, u.Pool, u.User, u.Key, u.workspace))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	old.workspace = u.workspace
	return old, nil
}

// load finds an upload of any user when user is nil, so that another admin
// can end an abandoned upload.
func (h *poolUploads) load(ctx context.Context, ws, user, pool, id uuid.UUID) (*poolUpload, error) {
	u, err := scanPoolUpload(h.db.QueryRowContext(ctx, `SELECT `+poolUploadColumns+` FROM storage_pool_uploads WHERE id=$1 AND pool_id=$2 AND ($3 OR user_id=$4)
 AND EXISTS(SELECT FROM storage_pools p WHERE p.id=pool_id AND p.workspace_id=$5)`, id, pool, user == uuid.Nil, user, ws))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, apperr.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	u.workspace = ws
	return u, nil
}

func (h *poolUploads) request(c fiber.Ctx, own bool) (*poolUpload, error) {
	ws, user, pool, err := h.gate.Scope(c)
	if err != nil {
		return nil, err
	}
	id, err := pathID(c, "uploadId", "Invalid upload id")
	if err != nil {
		return nil, err
	}
	if !own {
		user = uuid.Nil
	}
	return h.load(c.Context(), ws, user, pool, id)
}

func (h *poolUploads) Get(c fiber.Ctx) error {
	u, err := h.request(c, false)
	if err != nil {
		return err
	}
	return h.respond(c, u, 200, nil)
}

func (h *poolUploads) Chunk(c fiber.Ctx) error {
	u, err := h.request(c, true)
	if err != nil {
		c.RequestCtx().SetConnectionClose() // the body stays unread
		return err
	}
	chunk, err := readPoolChunk(c)
	if err != nil {
		c.RequestCtx().SetConnectionClose()
		if errors.Is(err, errPoolChunkSize) {
			return poolUploadFail(c, 413, "invalid_chunk", "The chunk is too large or has no length", u)
		}
		return poolUploadFail(c, 408, "chunk_incomplete", "The chunk did not arrive completely. Try again.", u)
	}
	offset, err := strconv.ParseInt(c.Query("offset"), 10, 64)
	if err != nil {
		return poolUploadFail(c, 400, "invalid_chunk", "Invalid chunk offset", u)
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolUploadTimeout)
	defer cancel()
	if u.State == "uploading" && offset == u.Sent {
		next, err := h.claim(ctx, u)
		if err != nil {
			return h.respond(c, u, 200, err)
		}
		defer h.release(ctx, next)
		u = next
	}
	switch {
	case u.State != "uploading":
		return poolUploadFail(c, 409, "finished", "This upload has already finished", u)
	case offset != u.Sent:
		return poolUploadFail(c, 409, "offset_mismatch", "Continue from the returned offset", u)
	case !validPoolChunk(int64(len(chunk)), u.Size-u.Sent):
		return poolUploadFail(c, 400, "invalid_chunk", "Unexpected chunk length", u)
	}
	return h.respond(c, u, 200, h.advance(ctx, u, chunk))
}

// validPoolChunk accepts the rest of the file or a whole number of units.
func validPoolChunk(n, left int64) bool {
	return n == left || n > 0 && n < left && n%poolChunkUnit == 0
}

var errPoolChunkSize = errors.New("chunk length is missing or too large")

func readPoolChunk(c fiber.Ctx) ([]byte, error) {
	n := c.Request().Header.ContentLength()
	if n < 0 || n > poolChunkMax {
		return nil, errPoolChunkSize
	}
	body := c.Request().BodyStream()
	if body == nil {
		return c.Request().Body(), nil
	}
	// The server's 20 second read timeout is too short for slow uplinks.
	if err := c.RequestCtx().Conn().SetReadDeadline(time.Now().Add(poolUploadTimeout)); err != nil {
		return nil, err
	}
	chunk := make([]byte, n)
	_, err := io.ReadFull(body, chunk)
	return chunk, err
}

// Cancel waits for a running chunk, so its result decides the final state.
func (h *poolUploads) Cancel(c fiber.Ctx) error {
	u, err := h.request(c, false)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolUploadTimeout)
	defer cancel()
	for waited := time.Duration(0); ; waited += 250 * time.Millisecond {
		if u.State != "uploading" {
			return h.respond(c, u, 200, nil)
		}
		next, err := h.claim(ctx, u)
		if err == nil {
			defer h.release(ctx, next)
			// Recheck after waiting for the lease and attribute cancellation
			// to the current administrator, preserving the original uploader.
			_, actor, _, err := h.gate.Scope(c)
			if err != nil {
				return err
			}
			next.cancelActor = actor
			return h.respond(c, next, 200, h.stop(ctx, next))
		}
		if !errors.Is(err, errPoolUploadBusy) || waited >= 30*time.Second {
			return h.respond(c, u, 200, err)
		}
		time.Sleep(250 * time.Millisecond)
		if u, err = h.load(ctx, u.workspace, u.User, u.Pool, u.ID); err != nil {
			return err
		}
	}
}
