package handlers

import (
	"context"
	"database/sql"
	"errors"
	"strconv"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type balanceProposal struct {
	ID         uuid.UUID `json:"id"`
	Source     uuid.UUID `json:"source_account_id"`
	SourceName string    `json:"source_name"`
	Origin     string    `json:"origin"`
	State      string    `json:"state"`
	Used       int64     `json:"used_bytes"`
	Total      int64     `json:"total_bytes"`
	Target     int64     `json:"target_bytes"`
	Estimated  int64     `json:"estimated_bytes"`
	Kind       string    `json:"kind"`
	// Index totals of the rule, also beyond the files in this proposal.
	Matched      int64         `json:"matched_files"`
	MatchedBytes int64         `json:"matched_bytes"`
	CreatedAt    time.Time     `json:"created_at"`
	ExpiresAt    time.Time     `json:"expires_at"`
	DecidedAt    *time.Time    `json:"decided_at"`
	Items        []balanceItem `json:"items,omitempty"`
}

type balanceItem struct {
	ID              uuid.UUID  `json:"id"`
	FileID          string     `json:"file_id"`
	Name            string     `json:"name"`
	Size            int64      `json:"size_bytes"`
	ModifiedAt      time.Time  `json:"modified_at"`
	Shared          bool       `json:"shared"`
	Destination     *uuid.UUID `json:"destination_account_id"`
	DestinationName *string    `json:"destination_name"`
	Provider        *string    `json:"destination_provider"`
	Method          string     `json:"method"`
	SameFolder      bool       `json:"same_folder"`
	State           string     `json:"state"`
	Reason          string     `json:"reason"`
	Job             *uuid.UUID `json:"job_id"`
}

const balanceName = `COALESCE(NULLIF(a.account_email,''),a.display_name)`

func loadProposals(ctx context.Context, q poolExec, ws uuid.UUID, id, before *uuid.UUID, limit int) ([]balanceProposal, error) {
	rows, err := q.QueryContext(ctx, `SELECT p.id,p.source_account_id,`+balanceName+`,p.origin,
 CASE WHEN p.state='open' AND p.expires_at<=now() THEN 'expired' ELSE p.state END,
 p.used_bytes,p.total_bytes,p.target_bytes,p.estimated_bytes,p.kind,p.matched_files,p.matched_bytes,p.created_at,p.expires_at,p.decided_at
 FROM balance_proposals p JOIN storage_accounts a ON a.id=p.source_account_id
 WHERE p.workspace_id=$1 AND ($2::uuid IS NULL OR p.id=$2) AND ($3::uuid IS NULL OR p.id<$3) ORDER BY p.id DESC LIMIT $4`, ws, id, before, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []balanceProposal{}
	for rows.Next() {
		var p balanceProposal
		if err := rows.Scan(&p.ID, &p.Source, &p.SourceName, &p.Origin, &p.State, &p.Used, &p.Total, &p.Target, &p.Estimated, &p.Kind, &p.Matched, &p.MatchedBytes, &p.CreatedAt, &p.ExpiresAt, &p.DecidedAt); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func loadProposal(ctx context.Context, q poolExec, ws, id uuid.UUID) (balanceProposal, error) {
	list, err := loadProposals(ctx, q, ws, &id, nil, 1)
	if err != nil {
		return balanceProposal{}, err
	}
	if len(list) == 0 {
		return balanceProposal{}, apperr.ErrNotFound
	}
	p := list[0]
	rows, err := q.QueryContext(ctx, `SELECT i.id,i.file_id,i.name,i.size_bytes,i.modified_at,i.shared,i.destination_account_id,`+balanceName+`,
 v.slug,i.method,i.folder_id<>'',i.state,i.reason,i.job_id FROM balance_items i LEFT JOIN storage_accounts a ON a.id=i.destination_account_id
 LEFT JOIN providers v ON v.id=a.provider_id
 WHERE i.proposal_id=$1 ORDER BY i.id`, id)
	if err != nil {
		return p, err
	}
	defer rows.Close()
	for rows.Next() {
		var i balanceItem
		if err := rows.Scan(&i.ID, &i.FileID, &i.Name, &i.Size, &i.ModifiedAt, &i.Shared, &i.Destination, &i.DestinationName,
			&i.Provider, &i.Method, &i.SameFolder, &i.State, &i.Reason, &i.Job); err != nil {
			return p, err
		}
		p.Items = append(p.Items, i)
	}
	return p, rows.Err()
}

// balancePage reads ?before and ?limit, newest first.
func balancePage(c fiber.Ctx) (before *uuid.UUID, limit int, err error) {
	limit = 50
	if raw := c.Query("limit"); raw != "" {
		if limit, err = strconv.Atoi(raw); err != nil || limit < 1 || limit > 50 {
			return nil, 0, apperr.New(apperr.KindBadRequest, "limit must be 1 to 50")
		}
	}
	if raw := c.Query("before"); raw != "" {
		id, err := uuid.Parse(raw)
		if err != nil {
			return nil, 0, apperr.New(apperr.KindBadRequest, "Invalid before id")
		}
		before = &id
	}
	return before, limit, nil
}

func (b *balanceHandler) Proposals(c fiber.Ctx) error {
	ws, _, err := b.pools.scope(c)
	if err != nil {
		return err
	}
	before, limit, err := balancePage(c)
	if err != nil {
		return err
	}
	list, err := loadProposals(c.Context(), b.pools.app.DB, ws, nil, before, limit)
	if err != nil {
		return err
	}
	return dtos.OK(c, list)
}

func (b *balanceHandler) proposalScope(c fiber.Ctx) (ws, user, id uuid.UUID, err error) {
	if ws, user, err = b.pools.scope(c); err != nil {
		return
	}
	id, err = pathID(c, "id", "Invalid id")
	return
}

func (b *balanceHandler) Proposal(c fiber.Ctx) error {
	ws, _, id, err := b.proposalScope(c)
	if err != nil {
		return err
	}
	return b.answer(c, ws, id, fiber.StatusOK)
}

func (b *balanceHandler) answer(c fiber.Ctx, ws, id uuid.UUID, status int) error {
	p, err := loadProposal(c.Context(), b.pools.app.DB, ws, id)
	if err != nil {
		return err
	}
	return dtos.Response(c, status, p, nil, "")
}

// balanceError hides provider text. Expected outcomes are conflicts.
func balanceError(err error) error {
	var none balanceNoPlan
	var known *apperr.Error
	switch {
	case errors.As(err, &none):
		return apperr.New(apperr.KindConflict, "%s", none.Error())
	case errors.Is(err, errBalanceFull):
		return apperr.New(apperr.KindConflict, "The destination has no room above its reserve")
	case errors.As(err, &known):
		return err
	}
	return driveError(err)
}

func (b *balanceHandler) Propose(c fiber.Ctx) error {
	ws, user, err := b.pools.scope(c)
	if err != nil {
		return err
	}
	var req struct {
		Source uuid.UUID `json:"source_account_id"`
	}
	if err := balanceBody(c, &req); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(c.Context(), balanceTimeout)
	defer cancel()
	id, err := b.propose(ctx, ws, user, req.Source, "manual")
	if err != nil {
		return balanceError(err)
	}
	return b.answer(c, ws, id, fiber.StatusCreated)
}

func (b *balanceHandler) Dismiss(c fiber.Ctx) error {
	ws, user, id, err := b.proposalScope(c)
	if err != nil {
		return err
	}
	err = b.pools.tx(c.Context(), ws, user, func(tx *sql.Tx) error {
		if _, err := loadProposal(c.Context(), tx, ws, id); err != nil {
			return err
		}
		res, err := tx.ExecContext(c.Context(), `UPDATE balance_proposals SET state='dismissed',decided_by=$2,decided_at=now() WHERE id=$1 AND state='open'`, id, user)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil || n == 0 {
			return errors.Join(err, apperr.New(apperr.KindConflict, "This proposal was already decided"))
		}
		return nil
	})
	if err != nil {
		return err
	}
	return b.answer(c, ws, id, fiber.StatusOK)
}

// runDue proposes for one due policy. Moving next_at first means that only
// one server takes it and that a failing account cannot loop.
func (b *balanceHandler) runDue(ctx context.Context) (bool, error) {
	db := b.pools.app.DB
	var ws, account uuid.UUID
	var user uuid.NullUUID
	err := db.QueryRowContext(ctx, `UPDATE balance_policies b SET last_at=now(),next_at=now()+make_interval(hours=>interval_hours)
 WHERE account_id=(SELECT b.account_id FROM balance_policies b JOIN storage_accounts a ON a.id=b.account_id AND a.workspace_id=b.workspace_id
 WHERE b.enabled AND b.next_at<=now() ORDER BY b.next_at LIMIT 1 FOR UPDATE OF b SKIP LOCKED) RETURNING workspace_id,account_id,updated_by`).Scan(&ws, &account, &user)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	run, cancel := context.WithTimeout(ctx, balanceTimeout)
	defer cancel()
	result := "created"
	// The person who saved the policy must still be an owner or admin.
	err = b.pools.tx(run, ws, user.UUID, func(*sql.Tx) error { return nil })
	if err == nil {
		_, err = b.propose(run, ws, user.UUID, account, "schedule")
	}
	var none balanceNoPlan
	switch {
	case errors.As(err, &none):
		result = string(none)
	case errors.Is(err, apperr.ErrForbidden):
		result = "not_authorized"
	case err != nil:
		result = "unavailable"
	}
	_, err = db.ExecContext(ctx, `UPDATE balance_policies SET last_result=$2,enabled=enabled AND $2<>'not_authorized' WHERE account_id=$1`, account, result)
	return true, err
}

// StartBalance runs saved policies while the server listens. It only creates
// proposals. A person approves every move.
func StartBalance(r *fiber.App, a *app.Application) {
	b := newBalance(&s3GatewayHandler{app: a})
	ctx, cancel := context.WithCancel(context.Background())
	r.Hooks().OnListen(func(fiber.ListenData) error {
		go func() {
			ticker := time.NewTicker(time.Minute)
			defer ticker.Stop()
			for {
				for range 20 {
					more, err := b.runDue(ctx)
					if err != nil && ctx.Err() == nil {
						a.Logger.Warn("scheduled rebalance failed", "error", err)
					}
					if !more || err != nil {
						break
					}
				}
				select {
				case <-ctx.Done():
					return
				case <-ticker.C:
				}
			}
		}()
		return nil
	})
	r.Hooks().OnPreShutdown(func() error { cancel(); return nil })
}
