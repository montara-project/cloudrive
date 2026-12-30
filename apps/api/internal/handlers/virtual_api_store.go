package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"time"

	"cloudrive/api/internal/lib/apperr"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
)

type virtualMemberView struct {
	AccountID   uuid.UUID `json:"account_id"`
	DisplayName string    `json:"display_name"`
	Email       *string   `json:"email"`
	Provider    string    `json:"provider"`
	Status      string    `json:"status"`
	Priority    int32     `json:"priority"`
	Reserve     int64     `json:"reserve_bytes"`
	Limit       *int64    `json:"limit_bytes"`
	Used        int64     `json:"used_bytes"`
	Free        *int64    `json:"free_bytes"`
}

type virtualPoolView struct {
	ID        uuid.UUID           `json:"id"`
	Name      string              `json:"name"`
	Policy    string              `json:"policy"`
	Rules     json.RawMessage     `json:"rules"`
	Members   []virtualMemberView `json:"members"`
	CreatedAt time.Time           `json:"created_at"`
	UpdatedAt time.Time           `json:"updated_at"`
}

// virtualConflict explains the constraints that guard names and used pools.
func virtualConflict(err error) error {
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		switch pg.Code {
		case "23505":
			return apperr.New(apperr.KindConflict, "A virtual pool with this name already exists")
		case "23503":
			return apperr.New(apperr.KindConflict, "The pool or account is still used by files, uploads, S3 buckets or transfers. Remove them first.")
		}
	}
	return err
}

// loadVirtualPools returns every pool of the workspace when pool is nil.
func loadVirtualPools(ctx context.Context, q poolExec, ws uuid.UUID, pool *uuid.UUID) ([]virtualPoolView, error) {
	rows, err := q.QueryContext(ctx, `SELECT v.id,v.name,v.policy,v.rules,v.created_at,v.updated_at,
 m.account_id,a.display_name,a.account_email,p.slug,m.priority,m.reserve_bytes,m.limit_bytes,
 CASE WHEN a.workspace_id=v.workspace_id AND `+activeCategoryAccount+` THEN 'ok' ELSE 'disconnected' END,
 (SELECT COALESCE(sum(x.bytes),0)::bigint FROM virtual_placements x WHERE x.pool_id=m.pool_id AND x.account_id=m.account_id)
 FROM virtual_pools v JOIN virtual_pool_members m ON m.pool_id=v.id
 JOIN storage_accounts a ON a.id=m.account_id JOIN providers p ON p.id=a.provider_id
 WHERE v.workspace_id=$1 AND ($2::uuid IS NULL OR v.id=$2)
 ORDER BY lower(v.name),v.id,m.priority,m.account_id`, ws, pool)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []virtualPoolView{}
	for rows.Next() {
		var p virtualPoolView
		var m virtualMemberView
		var rules []byte
		if err := rows.Scan(&p.ID, &p.Name, &p.Policy, &rules, &p.CreatedAt, &p.UpdatedAt,
			&m.AccountID, &m.DisplayName, &m.Email, &m.Provider, &m.Priority, &m.Reserve, &m.Limit, &m.Status, &m.Used); err != nil {
			return nil, err
		}
		if len(out) == 0 || out[len(out)-1].ID != p.ID {
			p.Rules = rules
			out = append(out, p)
		}
		last := &out[len(out)-1]
		last.Members = append(last.Members, m)
	}
	return out, rows.Err()
}

func loadVirtualPool(ctx context.Context, q poolExec, ws, pool uuid.UUID) (virtualPoolView, error) {
	list, err := loadVirtualPools(ctx, q, ws, &pool)
	if err != nil {
		return virtualPoolView{}, err
	}
	if len(list) == 0 {
		return virtualPoolView{}, apperr.ErrNotFound
	}
	return list[0], nil
}

// saveVirtualPool applies the given fields. The caller owns the transaction.
func saveVirtualPool(ctx context.Context, tx *sql.Tx, ws, pool uuid.UUID, in virtualPoolInput) (virtualPoolView, error) {
	var none virtualPoolView
	// Placement holds this row FOR SHARE, so members cannot change under it.
	var stored []byte
	err := tx.QueryRowContext(ctx, `SELECT rules FROM virtual_pools WHERE id=$1 AND workspace_id=$2 FOR NO KEY UPDATE`, pool, ws).Scan(&stored)
	if errors.Is(err, sql.ErrNoRows) {
		return none, apperr.ErrNotFound
	}
	if err != nil {
		return none, err
	}
	if in.Members != nil {
		if err := replaceVirtualMembers(ctx, tx, ws, pool, *in.Members); err != nil {
			return none, err
		}
	}
	if in.Rules == nil {
		in.Rules = new([]virtualRuleInput)
		if err := json.Unmarshal(stored, in.Rules); err != nil {
			return none, err
		}
	}
	members, err := virtualMemberIDs(ctx, tx, pool)
	if err != nil {
		return none, err
	}
	for _, rule := range *in.Rules {
		if !slices.Contains(members, rule.AccountID) {
			return none, badVirtual("Every rule must name an account of this pool")
		}
	}
	rules, err := json.Marshal(*in.Rules)
	if err != nil {
		return none, err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE virtual_pools SET name=COALESCE($2,name),policy=COALESCE($3,policy),rules=$4::jsonb,updated_at=now() WHERE id=$1`,
		pool, in.Name, in.Policy, string(rules)); err != nil {
		return none, err
	}
	return loadVirtualPool(ctx, tx, ws, pool)
}

func virtualMemberIDs(ctx context.Context, tx *sql.Tx, pool uuid.UUID) ([]uuid.UUID, error) {
	rows, err := tx.QueryContext(ctx, `SELECT account_id FROM virtual_pool_members WHERE pool_id=$1`, pool)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

func replaceVirtualMembers(ctx context.Context, tx *sql.Tx, ws, pool uuid.UUID, members []virtualMemberInput) error {
	current, err := virtualMemberIDs(ctx, tx, pool)
	if err != nil {
		return err
	}
	for _, id := range current {
		if slices.ContainsFunc(members, func(m virtualMemberInput) bool { return m.AccountID == id }) {
			continue
		}
		// A foreign key refuses this while the account holds pool files.
		if _, err := tx.ExecContext(ctx, `DELETE FROM virtual_pool_members WHERE pool_id=$1 AND account_id=$2`, pool, id); err != nil {
			return err
		}
	}
	members = slices.Clone(members)
	slices.SortFunc(members, func(a, b virtualMemberInput) int { return slices.Compare(a.AccountID[:], b.AccountID[:]) })
	for _, m := range members {
		// A disconnected account may stay, but not join.
		if !slices.Contains(current, m.AccountID) {
			var id uuid.UUID
			err := tx.QueryRowContext(ctx, "SELECT a.id"+categorySources+" AND a.workspace_id=$1 AND a.id=$2 FOR SHARE OF a", ws, m.AccountID).Scan(&id)
			if errors.Is(err, sql.ErrNoRows) {
				return apperr.New(apperr.KindNotFound, "Storage account not found or not active in this workspace")
			}
			if err != nil {
				return err
			}
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO virtual_pool_members(pool_id,account_id,priority,reserve_bytes,limit_bytes) VALUES($1,$2,$3,$4,$5)
 ON CONFLICT (pool_id,account_id) DO UPDATE SET priority=EXCLUDED.priority,reserve_bytes=EXCLUDED.reserve_bytes,limit_bytes=EXCLUDED.limit_bytes`,
			pool, m.AccountID, *m.Priority, m.Reserve, m.Limit); err != nil {
			return err
		}
	}
	return nil
}
