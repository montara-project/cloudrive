package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

// poolUploadAccount is one live-verified upload target. Free is nil when
// Google reports no limit. Reserve is the part of it that stays free.
type poolUploadAccount struct {
	ID, Epoch             uuid.UUID
	Name, Email, Identity string
	Free                  *int64
	Reserve               int64
	Source                connectors.PoolUploadSource
}

type poolUploadEvent struct {
	Workspace, Pool, User, Account, Upload uuid.UUID
	Action, Reason, FileID, FileName       string
	Size                                   int64
}

type poolUpload struct {
	cancelActor                  uuid.UUID
	ID, Pool, User               uuid.UUID
	Key                          uuid.UUID
	Hash                         []byte
	Folder, Name, Mime           string
	Size                         int64
	State, Reason                string
	Account, Epoch               uuid.NullUUID
	AccountName, Email, Identity string
	Tried                        []uuid.UUID
	Failovers                    int
	Session, FileID              string
	Sent                         int64
	HashState                    []byte
	FinalMD5                     string
	Pending                      bool
	CreatedAt, UpdatedAt         time.Time
	FinishedAt                   sql.NullTime
	lease, workspace             uuid.UUID
	// resumed after so long that its space may have been promised again
	resumed bool
}

const poolUploadColumns = `id,pool_id,user_id,idempotency_key,request_hash,folder_id,name,mime_type,size,state,reason,
 account_id,account_epoch,account_name,account_email,identity,tried,failovers,session,file_id,sent,hash_state,final_md5,pending,created_at,updated_at,finished_at`

func scanPoolUpload(row interface{ Scan(...any) error }) (*poolUpload, error) {
	var u poolUpload
	var tried []byte
	err := row.Scan(&u.ID, &u.Pool, &u.User, &u.Key, &u.Hash, &u.Folder, &u.Name, &u.Mime, &u.Size, &u.State, &u.Reason,
		&u.Account, &u.Epoch, &u.AccountName, &u.Email, &u.Identity, &tried, &u.Failovers, &u.Session, &u.FileID, &u.Sent, &u.HashState, &u.FinalMD5, &u.Pending, &u.CreatedAt, &u.UpdatedAt, &u.FinishedAt)
	if err != nil {
		return nil, err
	}
	return &u, json.Unmarshal(tried, &u.Tried)
}

var errPoolUploadBusy = errors.New("upload is busy")

// claim takes the short lease that serializes provider calls for one upload,
// also across replicas, without holding a database connection meanwhile.
func (h *poolUploads) claim(ctx context.Context, u *poolUpload) (*poolUpload, error) {
	lease := uuid.New()
	next, err := scanPoolUpload(h.db.QueryRowContext(ctx, `UPDATE storage_pool_uploads SET lease=$2,lease_until=now()+$3*interval '1 second',updated_at=now()
 WHERE id=$1 AND state='uploading' AND lease_until<now() RETURNING `+poolUploadColumns, u.ID, lease, (poolUploadTimeout + 30*time.Second).Seconds()))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errPoolUploadBusy
	}
	if err != nil {
		return nil, err
	}
	next.lease, next.workspace = lease, u.workspace
	next.resumed = next.UpdatedAt.Sub(u.UpdatedAt) >= time.Hour
	return next, nil
}

func (h *poolUploads) release(ctx context.Context, u *poolUpload) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	// A failed release only delays the next attempt until the lease expires.
	_, _ = h.db.ExecContext(ctx, `UPDATE storage_pool_uploads SET lease=NULL,lease_until='-infinity' WHERE id=$1 AND lease=$2`, u.ID, u.lease)
}

// save stores the state reached so far, with an optional history event. The
// lease fences a worker that was overtaken after a stall.
func (h *poolUploads) save(ctx context.Context, u *poolUpload, event *poolUploadEvent) error {
	// Provider work already happened, so record it even past the deadline.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	tx, err := h.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = savePoolUpload(ctx, tx, u); err != nil {
		return err
	}
	if event != nil {
		if err = h.gate.Record(ctx, tx, *event); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func savePoolUpload(ctx context.Context, tx *sql.Tx, u *poolUpload) error {
	tried, err := json.Marshal(append([]uuid.UUID{}, u.Tried...))
	if err != nil {
		return err
	}
	err = tx.QueryRowContext(ctx, `UPDATE storage_pool_uploads SET state=$3,reason=$4,account_id=$5,account_epoch=$6,account_name=$7,account_email=$8,
 identity=$9,tried=$10,failovers=$11,session=$12,file_id=$13,sent=$14,hash_state=$15,final_md5=$16,pending=$17,updated_at=now(),
 finished_at=CASE WHEN $3='uploading' THEN NULL ELSE clock_timestamp() END
 WHERE id=$1 AND lease=$2 AND state='uploading' RETURNING updated_at,finished_at`, u.ID, u.lease, u.State, u.Reason, u.Account, u.Epoch, u.AccountName, u.Email,
		u.Identity, string(tried), u.Failovers, u.Session, u.FileID, u.Sent, u.HashState, u.FinalMD5, u.Pending).Scan(&u.UpdatedAt, &u.FinishedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return errPoolUploadBusy
	}
	return err
}

func (u *poolUpload) event(action, reason string) *poolUploadEvent {
	actor := u.User
	if action == "upload_canceled" && u.cancelActor != uuid.Nil {
		actor = u.cancelActor
	}
	return &poolUploadEvent{Workspace: u.workspace, Pool: u.Pool, User: actor, Account: u.Account.UUID, Upload: u.ID,
		Action: action, Reason: reason, FileID: u.publicFile(), FileName: u.Name, Size: u.Size}
}

// lockPoolUploads serializes reservations. One Google identity can serve
// several pools and workspaces, so the lock is not per pool.
func lockPoolUploads(ctx context.Context, tx *sql.Tx) error {
	_, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtext('storage_pool_uploads'))`)
	return err
}

// reserve assigns the account that the pool's routing picks. checked is the
// database time before the quotas were read: files finished since then are
// not yet part of the reported usage. It returns nil when nothing fits.
func (h *poolUploads) reserve(ctx context.Context, u *poolUpload, targets poolUploadTargets, checked time.Time) (*poolUploadAccount, error) {
	tx, err := h.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if err = lockPoolUploads(ctx, tx); err != nil {
		return nil, err
	}
	reserved, err := capacityHeld(ctx, tx, u.ID, checked, false)
	if err != nil {
		return nil, err
	}
	best := targets.Routing.pick(targets.Accounts, u, reserved)
	if best == nil {
		return nil, nil
	}
	u.Account = uuid.NullUUID{UUID: best.ID, Valid: true}
	u.Epoch = uuid.NullUUID{UUID: best.Epoch, Valid: true}
	u.AccountName, u.Email, u.Identity = best.Name, best.Email, best.Identity
	if err = savePoolUpload(ctx, tx, u); err != nil {
		return nil, err
	}
	return best, tx.Commit()
}

// recheck proves that the upload still fits its account above the reserve.
// commit, if set, stores the state that announces the last byte, under the
// same lock, so that no other upload can count on this space.
func (h *poolUploads) recheck(ctx context.Context, u *poolUpload, a *poolUploadAccount, checked time.Time, commit func()) error {
	tx, err := h.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = lockPoolUploads(ctx, tx); err != nil {
		return err
	}
	if a.Free != nil {
		held, err := capacityHeld(ctx, tx, u.ID, checked, !u.resumed)
		if err != nil {
			return err
		}
		if !capacityFits(*a.Free-a.Reserve-held[a.Identity], u.Size) {
			return connectors.ErrPoolStorageFull
		}
	}
	// Google took time to answer, so this is the last word before the send.
	if h.links != nil {
		if err = h.links.permit(ctx, tx, u.Key); err != nil {
			return err
		}
	}
	if commit != nil {
		commit()
		if err = savePoolUpload(ctx, tx, u); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func pickPoolAccount(list []poolUploadAccount, tried []uuid.UUID, reserved map[string]int64, size int64) *poolUploadAccount {
	var best *poolUploadAccount
	var room int64
	skip := map[string]bool{"": true} // no identity, no way to verify the owner
	for _, a := range list {
		if slices.Contains(tried, a.ID) {
			skip[a.Identity] = true // an alias shares the failed account's quota and access
		}
	}
	for i := range list {
		a := &list[i]
		if skip[a.Identity] {
			continue
		}
		skip[a.Identity] = true
		if a.Free == nil {
			if best == nil {
				best, room = a, -1
			}
			continue
		}
		free := *a.Free - a.Reserve - reserved[a.Identity]
		if capacityFits(free, size) && (best == nil || free > room) {
			best, room = a, free
		}
	}
	return best
}

var errPoolNameTaken = errors.New("name is being uploaded")

// insert also retires sessions nobody continued for a day, and idle ones in
// this pool that would later add a second file with this name. checked is the
// database time before Google was asked for the name.
func (h *poolUploads) insert(ctx context.Context, u *poolUpload, checked time.Time) (bool, error) {
	tx, err := h.db.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	if err = lockPoolUploads(ctx, tx); err != nil {
		return false, err
	}
	// Visitors of an upload link never end a recent upload of someone else.
	rows, err := tx.QueryContext(ctx, `UPDATE storage_pool_uploads SET state='failed',reason=CASE WHEN final_md5='' THEN 'expired' ELSE 'unconfirmed' END,
 session='',hash_state=NULL,lease=NULL,finished_at=now() WHERE state='uploading' AND lease_until<now() AND idempotency_key<>$4
 AND (updated_at<now()-interval '24 hours' OR $5 AND pool_id=$1 AND folder_id=$2 AND name=$3 AND final_md5='' AND updated_at<now()-interval '2 minutes') RETURNING `+poolUploadColumns, u.Pool, u.Folder, u.Name, u.Key, h.links == nil)
	if err != nil {
		return false, err
	}
	var old []*poolUpload
	for rows.Next() {
		e, err := scanPoolUpload(rows)
		if err != nil {
			rows.Close()
			return false, err
		}
		old = append(old, e)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return false, err
	}
	for _, e := range old {
		if err = tx.QueryRowContext(ctx, "SELECT workspace_id FROM storage_pools WHERE id=$1", e.Pool).Scan(&e.workspace); err != nil {
			return false, err
		}
		if err = h.gate.Record(ctx, tx, *e.event("upload_failed", e.Reason)); err != nil {
			return false, err
		}
	}
	// Any other open upload can still create this name, and one that ended
	// after the check may have done so.
	var active bool
	if err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM storage_pool_uploads WHERE folder_id=$1 AND name=$2
 AND (state='uploading' OR (state='completed' OR reason IN ('unconfirmed','verification_failed')) AND finished_at>$6)
 AND NOT (pool_id=$3 AND user_id=$4 AND idempotency_key=$5))`, u.Folder, u.Name, u.Pool, u.User, u.Key, checked).Scan(&active); err != nil {
		return false, err
	}
	if active {
		return false, errPoolNameTaken
	}
	u.lease = uuid.New()
	err = tx.QueryRowContext(ctx, `INSERT INTO storage_pool_uploads(pool_id,user_id,idempotency_key,request_hash,folder_id,name,mime_type,size,lease,lease_until)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,now()+$10*interval '1 second') ON CONFLICT DO NOTHING RETURNING id,created_at,updated_at`,
		u.Pool, u.User, u.Key, u.Hash, u.Folder, u.Name, u.Mime, u.Size, u.lease, (poolUploadTimeout+30*time.Second).Seconds()).Scan(&u.ID, &u.CreatedAt, &u.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return false, tx.Commit()
	}
	if err != nil {
		return false, err
	}
	return true, tx.Commit()
}
