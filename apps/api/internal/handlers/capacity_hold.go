package handlers

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"cloudrive/api/internal/lib/apperr"
	"github.com/google/uuid"
)

var (
	// ErrCapacityFull is definite: the bytes do not fit above the reserve.
	ErrCapacityFull = errors.New("not enough space above the account's reserve")
	// ErrCapacityHoldGone means the space must be reserved again.
	ErrCapacityHoldGone = errors.New("capacity hold expired")
)

// CapacityRoom is a live view of one account's quota. Known is false when the
// provider proves no limit for this account. That is not proof of free space.
type CapacityRoom struct {
	AccountID                     uuid.UUID
	Identity, Kind                string
	Known                         bool
	Total, Used, Reserve, Pending int64
	Available                     int64 // after the reserve and all pending writes
	Checked                       time.Time
}

// CapacityHold promises Bytes on Account to one write, identified by ID.
type CapacityHold struct {
	ID, Workspace, Account uuid.UUID
	Bytes                  int64
}

// Every pending write, whoever started it. An idle upload stops counting
// after an hour and has to fit again when it resumes. Only an upload whose
// last byte was announced can have left a file.
const capacityWrites = `(SELECT id,identity,size,created_at,final_md5<>'' AS committing,state='uploading' AND updated_at>now()-interval '1 hour' AS open,
 CASE WHEN state IN ('completed','failed') AND final_md5<>'' THEN finished_at END AS finished_at,
 finished_at AS ended FROM storage_pool_uploads WHERE identity<>''
 UNION ALL SELECT id,identity,bytes,created_at,committing,finished_at IS NULL AND expires_at>now(),finished_at,finished_at FROM storage_capacity_holds)`

// capacityHeld sums the other writes per quota owner. Writes finished after
// checked are not yet part of the usage read then. Before a commit, last lets
// the older of two writes win: it ignores younger ones that are not
// committing, and those count it. The caller holds lockPoolUploads.
func capacityHeld(ctx context.Context, q poolExec, id uuid.UUID, checked time.Time, last bool) (map[string]int64, error) {
	// ended repeats the bound on a bare column, so finished uploads use their index.
	rows, err := q.QueryContext(ctx, `SELECT identity,sum(size)::bigint FROM `+capacityWrites+` x WHERE id<>$1 AND (ended>$2 OR open) AND (finished_at>$2 OR open
 AND (NOT $3 OR committing OR (created_at,id)<(SELECT o.created_at,o.id FROM `+capacityWrites+` o WHERE o.id=$1))) GROUP BY identity`, id, checked, last)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	held := map[string]int64{}
	for rows.Next() {
		var identity string
		var size int64
		if err = rows.Scan(&identity, &size); err != nil {
			return nil, err
		}
		held[identity] = size
	}
	return held, rows.Err()
}

func capacityReserve(ctx context.Context, q poolExec, account uuid.UUID, identity string) (n int64, err error) {
	err = q.QueryRowContext(ctx, "SELECT storage_capacity_reserve($1,$2)", account, identity).Scan(&n)
	return n, err
}

// capacityFits also refuses empty files on a full account, as smart upload does.
func capacityFits(room, size int64) bool { return room > 0 && room >= size }

// capacityTx reads the provider, then runs fn with the resulting room while
// no other write can be promised space.
func (h *s3GatewayHandler) capacityTx(ctx context.Context, ws, account, hold uuid.UUID, last bool, fn func(*sql.Tx, CapacityRoom) error) (CapacityRoom, error) {
	room := CapacityRoom{AccountID: account}
	a, err := loadCapacityAccount(ctx, h.app.DB, ws, account)
	if err != nil {
		return room, err
	}
	reading, err := readCapacity(ctx, h.app, a, false)
	if err != nil {
		return room, err
	}
	tx, err := h.app.DB.BeginTx(ctx, nil)
	if err != nil {
		return room, err
	}
	defer tx.Rollback()
	// The reading must still describe the connected account.
	err = tx.QueryRowContext(ctx, "SELECT a.id"+categorySources+" AND a.id=$1 AND a.category_epoch=$2 FOR SHARE OF a", account, a.Epoch).Scan(new(uuid.UUID))
	if errors.Is(err, sql.ErrNoRows) {
		return room, apperr.ErrNotFound
	}
	if err != nil {
		return room, err
	}
	if err = lockPoolUploads(ctx, tx); err != nil {
		return room, err
	}
	held, err := capacityHeld(ctx, tx, hold, a.Checked, last)
	if err != nil {
		return room, err
	}
	room.Identity, room.Kind, room.Known, room.Used, room.Pending, room.Checked = reading.Identity, reading.Kind, reading.Total != nil, reading.Used, held[reading.Identity], a.Checked
	if room.Reserve, err = capacityReserve(ctx, tx, account, reading.Identity); err != nil {
		return room, err
	}
	if room.Known {
		room.Total = *reading.Total
		room.Available = max(room.Total-room.Used-room.Reserve-room.Pending, 0)
	}
	if fn != nil {
		if err = fn(tx, room); err != nil {
			return room, err
		}
	}
	return room, tx.Commit()
}

// CapacityRoom reads the account's quota live and holds nothing.
func (h *s3GatewayHandler) CapacityRoom(ctx context.Context, ws, account uuid.UUID) (CapacityRoom, error) {
	return h.capacityTx(ctx, ws, account, uuid.Nil, false, nil)
}

// ReserveCapacity holds space for one write. The same ID replaces its hold.
func (h *s3GatewayHandler) ReserveCapacity(ctx context.Context, hold CapacityHold) (CapacityRoom, error) {
	if hold.ID == uuid.Nil || hold.Workspace == uuid.Nil || hold.Bytes < 0 || hold.Bytes > maxPoolUploadSize {
		return CapacityRoom{}, apperr.New(apperr.KindBadRequest, "Invalid capacity hold")
	}
	full := false
	room, err := h.capacityTx(ctx, hold.Workspace, hold.Account, hold.ID, false, func(tx *sql.Tx, room CapacityRoom) error {
		if full = room.Known && !capacityFits(room.Available, hold.Bytes); full {
			_, err := tx.ExecContext(ctx, "DELETE FROM storage_capacity_holds WHERE id=$1 AND workspace_id=$2 AND finished_at IS NULL", hold.ID, hold.Workspace)
			return err
		}
		res, err := tx.ExecContext(ctx, `INSERT INTO storage_capacity_holds AS c(id,workspace_id,account_id,identity,bytes,expires_at)
 VALUES($1,$2,$3,$4,$5,clock_timestamp()+interval '1 hour') ON CONFLICT(id) DO UPDATE SET account_id=excluded.account_id,identity=excluded.identity,
 bytes=excluded.bytes,committing=false,created_at=excluded.created_at,expires_at=excluded.expires_at,finished_at=NULL WHERE c.workspace_id=excluded.workspace_id`,
			hold.ID, hold.Workspace, hold.Account, room.Identity, hold.Bytes)
		return capacityChanged(res, err)
	})
	if err == nil && full {
		err = ErrCapacityFull
	}
	return room, err
}

// ConfirmCapacity rechecks a hold right before the request that commits the
// file, because Gmail or another app may have used the space meanwhile.
func (h *s3GatewayHandler) ConfirmCapacity(ctx context.Context, id uuid.UUID) error {
	hold, identity := CapacityHold{ID: id}, ""
	err := h.app.DB.QueryRowContext(ctx, `SELECT workspace_id,account_id,identity,bytes FROM storage_capacity_holds
 WHERE id=$1 AND finished_at IS NULL AND expires_at>now()`, id).Scan(&hold.Workspace, &hold.Account, &identity, &hold.Bytes)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrCapacityHoldGone
	}
	if err != nil {
		return err
	}
	_, err = h.capacityTx(ctx, hold.Workspace, hold.Account, id, true, func(tx *sql.Tx, room CapacityRoom) error {
		if room.Identity != identity { // the account now is another user
			return ErrCapacityHoldGone
		}
		if room.Known && !capacityFits(room.Available, hold.Bytes) {
			return ErrCapacityFull
		}
		res, err := tx.ExecContext(ctx, `UPDATE storage_capacity_holds SET committing=true,expires_at=clock_timestamp()+interval '1 hour'
 WHERE id=$1 AND account_id=$2 AND bytes=$3 AND finished_at IS NULL AND expires_at>now()`, id, hold.Account, hold.Bytes)
		return capacityChanged(res, err)
	})
	return err
}

// ExtendCapacity keeps a hold alive during a long write.
func (h *s3GatewayHandler) ExtendCapacity(ctx context.Context, id uuid.UUID) error {
	return capacityChanged(h.app.DB.ExecContext(ctx, `UPDATE storage_capacity_holds SET expires_at=clock_timestamp()+interval '1 hour'
 WHERE id=$1 AND finished_at IS NULL AND expires_at>now()`, id))
}

// FinishCapacity ends a hold. Written bytes count until the usage is read
// again. Repeating it, or finishing an expired hold, is no error.
func (h *s3GatewayHandler) FinishCapacity(ctx context.Context, id uuid.UUID, written bool) error {
	query := "DELETE FROM storage_capacity_holds WHERE id=$1 AND finished_at IS NULL"
	if written {
		query = "UPDATE storage_capacity_holds SET finished_at=clock_timestamp() WHERE id=$1 AND finished_at IS NULL"
	}
	_, err := h.app.DB.ExecContext(ctx, query, id)
	return err
}

func capacityChanged(res sql.Result, err error) error {
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil || n > 0 {
		return err
	}
	return ErrCapacityHoldGone
}
