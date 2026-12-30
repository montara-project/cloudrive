package handlers

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"

	"cloudrive/api/internal/lib/apperr"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

var fiberUnavailable = &apperr.Error{Kind: apperr.Kind(fiber.StatusServiceUnavailable), Message: "Transfers are not available"}

const (
	transferMaxSelection = 200
	transferMaxItems     = 20000
	transferMaxDepth     = 64
	transferMaxOpen      = 50
	transferHistory      = 500
)

// TransferItem names a selected object, or the destination folder. Size and
// Checksum ("md5:<hex>") are what an approver saw; zero values are not checked.
type TransferItem struct {
	ID       string `json:"id"`
	Key      string `json:"key"`
	Folder   bool   `json:"folder"`
	Size     *int64 `json:"size,omitempty"`
	Checksum string `json:"checksum,omitempty"`
}

// TransferSubmission creates a job. Approved means that User approved exactly
// these items: the job starts by itself only if the scan confirms them.
type TransferSubmission struct {
	Workspace, User, Key uuid.UUID
	Origin, Operation    string
	Source, Destination  uuid.UUID
	// Instead of Destination. Left out of older request hashes.
	VirtualPool                  uuid.UUID `json:",omitzero"`
	SharedPool                   uuid.UUID `json:",omitzero"`
	Items                        []TransferItem
	Parent                       TransferItem
	FileConflict, FolderConflict string
	BandwidthBPS                 *int64
	Approved                     bool
	MaxBytes                     int64
}

func (i TransferItem) valid(root bool) bool {
	if len(i.ID) > 256 || len(i.Key) > 1024 || strings.ContainsAny(i.ID, "/\\'\" \r\n\t") || len(i.Checksum) > 128 || i.Size != nil && *i.Size < 0 {
		return false
	}
	return i.Key == "" && (root || i.ID != "") || validDrivePath(i.Key)
}

func validBandwidth(n *int64) bool { return n == nil || *n >= 65536 && *n <= 1<<30 }

func (s TransferSubmission) place() transferPlace {
	return transferPlace{s.Destination, s.VirtualPool, s.SharedPool, s.Parent.ID, s.Parent.Key}
}

func (s TransferSubmission) valid() bool {
	if s.Workspace == uuid.Nil || s.User == uuid.Nil || s.Key == uuid.Nil || s.Source == uuid.Nil || !s.place().valid() || s.Source == s.Destination ||
		s.Origin != "manual" && s.Origin != "balance" || s.Operation != "copy" && s.Operation != "move" || s.Approved && s.MaxBytes <= 0 ||
		len(s.Items) == 0 || len(s.Items) > transferMaxSelection || !validBandwidth(s.BandwidthBPS) {
		return false
	}
	switch s.FileConflict {
	case "ask", "skip", "rename":
	default:
		return false
	}
	switch s.FolderConflict {
	case "ask", "merge", "skip", "rename":
	default:
		return false
	}
	keys, folders := map[string]bool{}, map[string]bool{}
	for _, i := range s.Items {
		if !i.valid(false) || keys[i.ID+"\n"+i.Key] {
			return false
		}
		keys[i.ID+"\n"+i.Key] = true
		folders[i.Key] = i.Folder || folders[i.Key]
	}
	// A child of a selected folder would otherwise be transferred twice.
	for _, i := range s.Items {
		for at := strings.LastIndexByte(i.Key, '/'); at > 0; at = strings.LastIndexByte(i.Key[:at], '/') {
			if folders[i.Key[:at]] {
				return false
			}
		}
	}
	return true
}

// SubmitTransfer queues a job. Replaying a Key returns the first job.
func (h *s3GatewayHandler) SubmitTransfer(ctx context.Context, s TransferSubmission) (uuid.UUID, error) {
	t, err := newTransferCenter(h.app)
	if err != nil {
		return uuid.Nil, err
	}
	id, _, err := t.submit(ctx, s)
	return id, err
}

// TransferStatus reads a job of this workspace.
func (h *s3GatewayHandler) TransferStatus(ctx context.Context, ws, job uuid.UUID) (TransferJob, error) {
	t := transferCenter{app: h.app, db: h.app.DB}
	j, err := t.job(ctx, ws, job)
	if err != nil {
		return TransferJob{}, err
	}
	return *j, nil
}

func (t *transferCenter) submit(ctx context.Context, s TransferSubmission) (id uuid.UUID, created bool, err error) {
	if !s.valid() {
		return id, false, apperr.New(apperr.KindBadRequest, "Invalid transfer request")
	}
	raw, err := json.Marshal(s)
	if err != nil {
		return id, false, err
	}
	hash := sha256.Sum256(raw)
	replay := func(q interface {
		QueryRowContext(context.Context, string, ...any) *sql.Row
	}) (bool, error) {
		var same bool
		err := q.QueryRowContext(ctx, `SELECT id,request_hash=$4 FROM storage_transfer_jobs WHERE workspace_id=$1 AND user_id=$2 AND idempotency_key=$3`,
			s.Workspace, s.User, s.Key, hash[:]).Scan(&id, &same)
		if errors.Is(err, sql.ErrNoRows) {
			return false, nil
		}
		if err == nil && !same {
			err = apperr.New(apperr.KindConflict, "This request key was used for a different transfer.")
		}
		return err == nil, err
	}
	src, err := t.endpoint(ctx, s.Workspace, &s.Source, uuid.Nil)
	if err != nil {
		// A replay must work after an account was disconnected.
		if found, e := replay(t.db); found || e != nil {
			return id, false, e
		}
		return id, false, transferHTTPError(err)
	}
	dst, err := t.target(ctx, s.Workspace, s.User, s.place(), uuid.Nil)
	if err != nil {
		if found, e := replay(t.db); found || e != nil {
			return id, false, e
		}
		return id, false, transferHTTPError(err)
	}
	selection, err := json.Marshal(s.Items)
	if err != nil {
		return id, false, err
	}
	err = t.tx(ctx, s.Workspace, s.User, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtext('storage_transfer_jobs'))`); err != nil {
			return err
		}
		if found, err := replay(tx); found || err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM storage_transfer_jobs WHERE workspace_id=$1 AND finished_at IS NOT NULL AND (finished_at<now()-interval '90 days'
 OR id IN (SELECT id FROM storage_transfer_jobs WHERE workspace_id=$1 AND finished_at IS NOT NULL ORDER BY id DESC OFFSET $2))
 AND NOT EXISTS(SELECT FROM storage_transfer_jobs u WHERE u.undo_of=storage_transfer_jobs.id AND u.finished_at IS NULL)`, s.Workspace, transferHistory); err != nil {
			return err
		}
		var open int
		if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM storage_transfer_jobs WHERE workspace_id=$1 AND finished_at IS NULL`, s.Workspace).Scan(&open); err != nil {
			return err
		}
		if open >= transferMaxOpen {
			return apperr.New(apperr.KindTooManyRequests, "Too many open transfers. Finish or cancel some first.")
		}
		created = true
		return tx.QueryRowContext(ctx, `INSERT INTO storage_transfer_jobs(workspace_id,user_id,created_by,idempotency_key,request_hash,origin,operation,file_conflict,folder_conflict,bandwidth_bps,
 source_account_id,source_epoch,source_name,source_provider,dest_account_id,dest_epoch,dest_name,dest_provider,dest_id,dest_key,selection,auto_approve,max_bytes,dest_virtual_pool_id,dest_shared_pool_id)
 VALUES($1,$2,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24) RETURNING id`,
			s.Workspace, s.User, s.Key, hash[:], s.Origin, s.Operation, s.FileConflict, s.FolderConflict, s.BandwidthBPS,
			s.Source, src.Epoch, src.Account.DisplayName, src.Account.Provider.Slug, nullUUID(s.Destination), dst.Epoch, dst.Account.DisplayName, dst.Account.Provider.Slug,
			s.Parent.ID, s.Parent.Key, string(selection), s.Approved, s.MaxBytes, nullUUID(s.VirtualPool), nullUUID(s.SharedPool)).Scan(&id)
	})
	return id, created && err == nil, err
}

// transferHTTPError keeps typed errors and hides provider text.
func transferHTTPError(err error) error {
	var known *apperr.Error
	if errors.As(err, &known) {
		return err
	}
	if errors.Is(err, errTransferAccount) {
		return apperr.New(apperr.KindConflict, "%s", transferMessages["account_changed"])
	}
	return driveError(err)
}
