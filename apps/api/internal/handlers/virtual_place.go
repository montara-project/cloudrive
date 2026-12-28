package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

// errVirtualFull is definite: no member has room for the bytes.
var errVirtualFull = fmt.Errorf("%w: %w", ErrCapacityFull, connectors.ErrPoolStorageFull)

// virtualNeed is one physical write. ID names its placement and its capacity
// hold. Account, if set, is the only member to consider.
type virtualNeed struct {
	ID              uuid.UUID
	Key             string
	Bytes, RuleSize int64
	Account         uuid.UUID
	Tried           []uuid.UUID
	Save            func(context.Context, *sql.Tx, virtualTarget) error
}

// virtualTarget is an opened member. Owner names the storage location,
// Identity the owner of its quota.
type virtualTarget struct {
	Account, Epoch            uuid.UUID
	Provider, Owner, Identity string
	Conn                      connectors.Connector
}

type virtualMember struct {
	virtualCandidate
	Reserve, Used int64
	Limit         *int64
	Slug          string
	Active        bool
	Epoch         uuid.UUID
	read          virtualReading
	ok            bool // read, and still the same account
}

type virtualMembership struct {
	policy  string
	rules   []virtualRuleInput
	last    uuid.UUID
	members []virtualMember
}

// The largest file one PutObject can store.
var virtualMaxPut = map[string]int64{"local": 64 << 20, "dropbox": 150_000_000, "onedrive": 250_000_000, "s3_compatible": 5 << 30}

func loadVirtualMembership(ctx context.Context, q poolExec, ws, pool, except uuid.UUID) (*virtualMembership, error) {
	p, rules := &virtualMembership{}, []byte(nil)
	// The API locks this row to change members.
	err := q.QueryRowContext(ctx, `SELECT v.policy,v.rules,coalesce((SELECT account_id FROM virtual_rotations WHERE pool_id=v.id),$3)
 FROM virtual_pools v JOIN workspaces w ON w.id=v.workspace_id WHERE v.id=$1 AND v.workspace_id=$2 AND w.deleted_at IS NULL FOR SHARE OF v`, pool, ws, uuid.Nil).
		Scan(&p.policy, &rules, &p.last)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, apperr.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if err = json.Unmarshal(rules, &p.rules); err != nil {
		return nil, err
	}
	rows, err := q.QueryContext(ctx, `SELECT m.account_id,m.priority,m.reserve_bytes,m.limit_bytes,p.slug,`+activeCategoryAccount+`,a.category_epoch,
 (SELECT coalesce(sum(bytes),0)::bigint FROM virtual_placements x WHERE x.pool_id=m.pool_id AND x.account_id=m.account_id AND x.id<>$3)
 FROM virtual_pool_members m JOIN storage_accounts a ON a.id=m.account_id JOIN providers p ON p.id=a.provider_id
 WHERE m.pool_id=$1 AND a.workspace_id=$2 ORDER BY m.priority,m.account_id`, pool, ws, except)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var m virtualMember
		if err = rows.Scan(&m.Account, &m.Priority, &m.Reserve, &m.Limit, &m.Slug, &m.Active, &m.Epoch, &m.Used); err != nil {
			return nil, err
		}
		p.members = append(p.members, m)
	}
	return p, rows.Err()
}

// virtualRooms reads the members, then runs fn with their room while no other
// write can be promised space. If that finds no room with cached readings, it
// asks the providers again.
func virtualRooms(ctx context.Context, a *app.Application, ws, pool, id, only uuid.UUID, last bool, fn func(*sql.Tx, *virtualMembership) error) error {
	for _, fresh := range []bool{false, true} {
		before, err := loadVirtualMembership(ctx, a.DB, ws, pool, id)
		if err != nil {
			return err
		}
		reads, cached := readVirtualMembers(ctx, a, ws, before.members, only, fresh)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		err = virtualTx(ctx, a.DB, ws, pool, id, last, reads, fn)
		if fresh || !cached || !errors.Is(err, errVirtualFull) && !errors.Is(err, connectors.ErrPoolUnavailable) {
			return err
		}
	}
	return nil
}

func virtualTx(ctx context.Context, db *sql.DB, ws, pool, id uuid.UUID, last bool, reads map[uuid.UUID]virtualReading, fn func(*sql.Tx, *virtualMembership) error) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// Wait for a change of the pool before taking the global lock.
	if err = tx.QueryRowContext(ctx, "SELECT id FROM virtual_pools WHERE id=$1 AND workspace_id=$2 FOR SHARE", pool, ws).Scan(new(uuid.UUID)); errors.Is(err, sql.ErrNoRows) {
		return apperr.ErrNotFound
	}
	if err != nil {
		return err
	}
	if err = lockPoolUploads(ctx, tx); err != nil {
		return err
	}
	p, err := loadVirtualMembership(ctx, tx, ws, pool, id)
	if err != nil {
		return err
	}
	if err = p.measure(ctx, tx, id, last, reads); err != nil {
		return err
	}
	if err = fn(tx, p); err != nil {
		return err
	}
	return tx.Commit()
}

// measure sets the room of every readable member. Members of one identity
// share its quota, its pending writes and the largest of their reserves.
func (p *virtualMembership) measure(ctx context.Context, tx *sql.Tx, id uuid.UUID, last bool, reads map[uuid.UUID]virtualReading) error {
	var oldest time.Time // counts a write twice rather than not at all
	reserve := map[string]int64{}
	for i := range p.members {
		m := &p.members[i]
		if m.read = reads[m.Account]; !m.Active || m.read.Conn == nil || m.read.err != nil || m.read.Epoch != m.Epoch {
			continue
		}
		m.ok = true
		if oldest.IsZero() || m.read.checked.Before(oldest) {
			oldest = m.read.checked
		}
		own, err := capacityReserve(ctx, tx, m.Account, m.read.Identity)
		if err != nil {
			return err
		}
		reserve[m.read.Identity] = max(reserve[m.read.Identity], own, m.Reserve)
	}
	held, err := capacityHeld(ctx, tx, id, oldest, last)
	if err != nil {
		return err
	}
	for i := range p.members {
		m := &p.members[i]
		if m.ok && m.read.total != nil {
			room := *m.read.total - m.read.used - reserve[m.read.Identity] - held[m.read.Identity]
			m.Room = &room
		}
		if m.Limit != nil {
			room := *m.Limit - m.Used
			if m.Room != nil {
				room = min(room, *m.Room)
			}
			m.Room = &room
		}
	}
	return nil
}

// virtualPlace picks a member, holds the space and records the placement in
// one transaction. An ID that is placed already stays on its account, because
// its bytes may have arrived there.
func virtualPlace(ctx context.Context, a *app.Application, ws, pool uuid.UUID, need virtualNeed) (virtualTarget, error) {
	var out virtualTarget
	if need.ID == uuid.Nil || need.Bytes < 0 || need.Bytes > maxPoolUploadSize {
		return out, apperr.New(apperr.KindBadRequest, "Invalid file size")
	}
	if need.RuleSize == 0 {
		need.RuleSize = need.Bytes
	}
	placed := true
	var at uuid.UUID
	err := a.DB.QueryRowContext(ctx, "SELECT account_id FROM virtual_placements WHERE id=$1 AND pool_id=$2", need.ID, pool).Scan(&at)
	if errors.Is(err, sql.ErrNoRows) {
		placed, at = false, need.Account
	} else if err != nil {
		return out, err
	} else if need.Account != uuid.Nil && need.Account != at {
		return out, ErrCapacityHoldGone
	}
	err = virtualRooms(ctx, a, ws, pool, need.ID, at, false, func(tx *sql.Tx, p *virtualMembership) error {
		skip := map[string]bool{}
		for _, m := range p.members {
			if m.ok && slices.Contains(need.Tried, m.Account) {
				skip[m.read.Identity] = true // an alias shares the quota and the access
			}
		}
		var list, willing []virtualCandidate
		unread := false
		for _, m := range p.members {
			limit, limited := virtualMaxPut[m.Slug]
			if at != uuid.Nil && m.Account != at || !placed && (slices.Contains(need.Tried, m.Account) || limited && need.Bytes > limit) {
				continue
			}
			if m.ok && (placed || !skip[m.read.Identity]) {
				list = append(list, m.virtualCandidate)
				if placed || !virtualCooled(m.Account, m.Epoch) {
					willing = append(willing, m.virtualCandidate)
				}
			} else if !m.ok && m.Active && !errors.Is(m.read.err, connectors.ErrDenied) {
				unread = true
			}
		}
		if at != uuid.Nil && len(willing) < len(list) { // the caller can still accept any member
			return connectors.ErrPoolUnavailable
		}
		best := virtualPick(p.policy, p.rules, willing, p.last, need.Key, need.Bytes, need.RuleSize)
		if best == uuid.Nil { // a member that refused lately is better than none
			best = virtualPick(p.policy, p.rules, list, p.last, need.Key, need.Bytes, need.RuleSize)
		}
		if best == uuid.Nil {
			if unread || placed && len(list) == 0 {
				return connectors.ErrPoolUnavailable
			}
			return errVirtualFull
		}
		out = p.members[slices.IndexFunc(p.members, func(m virtualMember) bool { return m.Account == best })].read.virtualTarget
		return saveVirtualPlacement(ctx, tx, ws, pool, need, out, p.policy == "round_robin" && at == uuid.Nil)
	})
	if err != nil {
		return virtualTarget{}, err
	}
	return out, nil
}

func saveVirtualPlacement(ctx context.Context, tx *sql.Tx, ws, pool uuid.UUID, need virtualNeed, t virtualTarget, rotate bool) error {
	if err := capacityChanged(tx.ExecContext(ctx, `INSERT INTO virtual_placements AS v(id,pool_id,account_id,bytes) VALUES($1,$2,$3,$4)
 ON CONFLICT(id) DO UPDATE SET bytes=excluded.bytes WHERE v.pool_id=excluded.pool_id AND v.account_id=excluded.account_id`, need.ID, pool, t.Account, need.Bytes)); err != nil {
		return err
	}
	// A live hold keeps its age and its commit, it only changes size.
	if err := capacityChanged(tx.ExecContext(ctx, `INSERT INTO storage_capacity_holds AS c(id,workspace_id,account_id,identity,bytes,expires_at)
 VALUES($1,$2,$3,$4,$5,clock_timestamp()+interval '1 hour') ON CONFLICT(id) DO UPDATE SET identity=excluded.identity,bytes=excluded.bytes,expires_at=excluded.expires_at,
 committing=c.committing AND c.expires_at>now(),created_at=CASE WHEN c.expires_at>now() THEN c.created_at ELSE excluded.created_at END
 WHERE c.workspace_id=excluded.workspace_id AND c.account_id=excluded.account_id AND c.finished_at IS NULL`, need.ID, ws, t.Account, t.Identity, need.Bytes)); err != nil {
		return err
	}
	if rotate {
		if _, err := tx.ExecContext(ctx, `INSERT INTO virtual_rotations(pool_id,account_id) VALUES($1,$2)
 ON CONFLICT(pool_id) DO UPDATE SET account_id=excluded.account_id`, pool, t.Account); err != nil {
			return err
		}
	}
	if need.Save != nil {
		return need.Save(ctx, tx, t)
	}
	return nil
}
