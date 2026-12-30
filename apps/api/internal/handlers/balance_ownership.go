package handlers

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type balanceOwnership struct {
	ID              uuid.UUID `json:"id"`
	FileID          string    `json:"file_id"`
	Name            string    `json:"name"`
	Size            int64     `json:"size_bytes"`
	Source          uuid.UUID `json:"source_account_id"`
	SourceName      string    `json:"source_name"`
	Destination     uuid.UUID `json:"destination_account_id"`
	DestinationName string    `json:"destination_name"`
	State           string    `json:"state"`
	Reason          string    `json:"reason"`
	CreatedAt       time.Time `json:"created_at"`
	UpdatedAt       time.Time `json:"updated_at"`

	from, to, previous string
	stale              bool
}

const loadOwnershipSQL = `SELECT o.id,o.file_id,o.name,o.size_bytes,o.source_account_id,COALESCE(NULLIF(s.account_email,''),s.display_name),
 o.destination_account_id,COALESCE(NULLIF(d.account_email,''),d.display_name),o.state,o.reason,o.created_at,o.updated_at,
 o.source_identity,o.destination_identity,o.previous_role,o.updated_at<now()-interval '2 minutes'
 FROM balance_ownerships o JOIN storage_accounts s ON s.id=o.source_account_id JOIN storage_accounts d ON d.id=o.destination_account_id
 WHERE o.workspace_id=$1 AND ($2::uuid IS NULL OR o.id=$2) AND ($3::uuid IS NULL OR o.id<$3) ORDER BY o.id DESC LIMIT $4`

func loadOwnerships(ctx context.Context, q poolExec, ws uuid.UUID, id, before *uuid.UUID, limit int) ([]balanceOwnership, error) {
	rows, err := q.QueryContext(ctx, loadOwnershipSQL, ws, id, before, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []balanceOwnership{}
	for rows.Next() {
		var o balanceOwnership
		if err := rows.Scan(&o.ID, &o.FileID, &o.Name, &o.Size, &o.Source, &o.SourceName, &o.Destination, &o.DestinationName, &o.State, &o.Reason,
			&o.CreatedAt, &o.UpdatedAt, &o.from, &o.to, &o.previous, &o.stale); err != nil {
			return nil, err
		}
		out = append(out, o)
	}
	return out, rows.Err()
}

func loadOwnership(ctx context.Context, q poolExec, ws, id uuid.UUID) (balanceOwnership, error) {
	list, err := loadOwnerships(ctx, q, ws, &id, nil, 1)
	if err != nil {
		return balanceOwnership{}, err
	}
	if len(list) == 0 {
		return balanceOwnership{}, apperr.ErrNotFound
	}
	return list[0], nil
}

func (b *balanceHandler) Ownerships(c fiber.Ctx) error {
	ws, _, err := b.pools.scope(c)
	if err != nil {
		return err
	}
	before, limit, err := balancePage(c)
	if err != nil {
		return err
	}
	list, err := loadOwnerships(c.Context(), b.pools.app.DB, ws, nil, before, limit)
	if err != nil {
		return err
	}
	return dtos.OK(c, list)
}

// ownershipPair holds both live accounts of a handover.
type ownershipPair struct {
	from, to     poolAccount
	source, dest connectors.GoogleBalanceSource
	fromID, toID connectors.PoolIdentity
	direct       bool
	reason       string // applies to every file of the pair
}

func (b *balanceHandler) pair(ctx context.Context, ws, from, to uuid.UUID) (ownershipPair, error) {
	var p ownershipPair
	accounts, err := b.pools.accounts(ctx, ws)
	if err != nil {
		return p, err
	}
	i := slices.IndexFunc(accounts, func(a poolAccount) bool { return a.ID == from })
	j := slices.IndexFunc(accounts, func(a poolAccount) bool { return a.ID == to })
	if i < 0 || j < 0 {
		return p, apperr.New(apperr.KindNotFound, "Google account not found in this workspace")
	}
	p.from, p.to = accounts[i], accounts[j]
	if p.source, err = b.open(ctx, p.from); err != nil {
		return p, err
	}
	if p.dest, err = b.open(ctx, p.to); err != nil {
		return p, err
	}
	var a, z connectors.PoolQuota
	if p.fromID, a, err = p.source.BalanceAccount(ctx); err != nil {
		return p, err
	}
	if p.toID, z, err = p.dest.BalanceAccount(ctx); err != nil {
		return p, err
	}
	domain := func(id connectors.PoolIdentity) string {
		return strings.ToLower(id.Email[strings.LastIndexByte(id.Email, '@')+1:])
	}
	switch {
	case p.fromID.PermissionID == p.toID.PermissionID:
		p.reason = "same_account"
	case a.LimitKnown && z.LimitKnown:
	// Google allows Workspace handovers inside one organization only.
	case a.Organization && z.Organization && domain(p.fromID) == domain(p.toID):
		p.direct = true
	default:
		p.reason = "different_organization"
	}
	return p, nil
}

type ownershipCheck struct {
	FileID  string `json:"file_id"`
	Name    string `json:"name"`
	Size    int64  `json:"size_bytes"`
	Allowed bool   `json:"allowed"`
	Reason  string `json:"reason"`
	Mode    string `json:"mode"`

	file   connectors.BalanceFile
	access connectors.BalanceAccess
}

func (p ownershipPair) check(ctx context.Context, id string) ownershipCheck {
	c := ownershipCheck{FileID: id, Mode: "offer", Reason: p.reason}
	if p.direct {
		c.Mode = "direct"
	}
	if c.Reason != "" {
		return c
	}
	f, err := p.source.BalanceFile(ctx, id)
	if err != nil {
		c.Reason = balanceReason(err)
		if errors.Is(err, connectors.ErrNotSupported) || errors.Is(err, connectors.ErrInvalidPath) {
			c.Reason = "not_supported"
		}
		return c
	}
	c.file, c.Name, c.Size = f, f.Name, max(f.Size, f.Quota)
	switch {
	case !f.OwnedByMe || f.Owner != p.fromID.PermissionID:
		c.Reason = "not_owned"
	case f.Folder: // the files inside would keep their owner
		c.Reason = "folder"
	case connectors.IsVirtualBlob(f.Name):
		c.Reason = "not_supported"
	case !f.CanShare:
		c.Reason = "not_shareable"
	default:
		if c.access, err = p.source.BalanceAccess(ctx, id, p.toID.PermissionID); err != nil {
			c.Reason = balanceReason(err)
		} else if c.access.Pending {
			c.Reason = "already_offered"
		}
	}
	return c
}

// ownershipChecks reads each file live and fits them into the destination.
func (b *balanceHandler) ownershipChecks(ctx context.Context, ws uuid.UUID, p ownershipPair, ids []string) ([]ownershipCheck, error) {
	out := make([]ownershipCheck, len(ids))
	poolEach(len(ids), func(i int) { out[i] = p.check(ctx, ids[i]) })
	room, err := b.link.Room(ctx, ws, p.to.ID)
	if err != nil {
		return nil, err
	}
	pending, err := pendingOffers(ctx, b.pools.app.DB, p.toID.PermissionID)
	if err != nil {
		return nil, err
	}
	left := room.Available - pending
	for i := range out {
		c := &out[i]
		if c.Reason != "" {
			continue
		}
		var active bool
		if err := b.pools.app.DB.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM balance_ownerships WHERE file_id=$1 AND state NOT IN ('completed','canceled','failed'))
 OR EXISTS(SELECT FROM balance_items WHERE file_id=$1 AND state='submitting')`, c.FileID).Scan(&active); err != nil {
			return nil, err
		}
		switch {
		case active:
			c.Reason = "already_offered"
		// A Workspace quota is unknown here. Google enforces it on the handover.
		case !p.direct && (!room.Known || room.Identity != p.toID.PermissionID || c.Size > left):
			c.Reason = "no_space"
		default:
			c.Allowed = true
			left -= c.Size
		}
	}
	return out, ctx.Err()
}

type ownershipRequest struct {
	Source      uuid.UUID `json:"source_account_id"`
	Destination uuid.UUID `json:"destination_account_id"`
	Files       []string  `json:"file_ids"`
	Confirm     string    `json:"confirm"`
}

func (b *balanceHandler) ownershipInput(c fiber.Ctx) (ws, user uuid.UUID, req ownershipRequest, err error) {
	if ws, user, err = b.pools.scope(c); err != nil {
		return
	}
	if err = balanceBody(c, &req); err != nil {
		return
	}
	slices.Sort(req.Files)
	req.Files = slices.Compact(req.Files)
	if len(req.Files) == 0 || len(req.Files) > 25 || slices.ContainsFunc(req.Files, func(id string) bool { return id == "root" || !poolFolderID.MatchString(id) }) {
		err = apperr.New(apperr.KindBadRequest, "Choose 1 to 25 Google files")
	}
	return
}

func (b *balanceHandler) PreviewOwnership(c fiber.Ctx) error {
	ws, _, req, err := b.ownershipInput(c)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(c.Context(), balanceTimeout)
	defer cancel()
	p, err := b.pair(ctx, ws, req.Source, req.Destination)
	if err != nil {
		return balanceError(err)
	}
	checks, err := b.ownershipChecks(ctx, ws, p, req.Files)
	if err != nil {
		return balanceError(err)
	}
	return dtos.OK(c, checks)
}

type ownershipResult struct {
	FileID    string            `json:"file_id"`
	OK        bool              `json:"ok"`
	Reason    string            `json:"reason"`
	Ownership *balanceOwnership `json:"ownership"`
}

// OfferOwnership starts a handover. Personal accounts still need the separate
// accept step. The row exists before Google is asked, so an interrupted
// request stays visible and can be checked.
func (b *balanceHandler) OfferOwnership(c fiber.Ctx) error {
	ws, user, req, err := b.ownershipInput(c)
	if err != nil {
		return err
	}
	if req.Confirm != "TRANSFER OWNERSHIP" {
		return apperr.New(apperr.KindBadRequest, "Type TRANSFER OWNERSHIP to confirm")
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Context()), balanceTimeout)
	defer cancel()
	if err := b.owner(ctx, ws, user, func(*sql.Tx) error { return nil }); err != nil {
		return err
	}
	p, err := b.pair(ctx, ws, req.Source, req.Destination)
	if err != nil {
		return balanceError(err)
	}
	checks, err := b.ownershipChecks(ctx, ws, p, req.Files)
	if err != nil {
		return balanceError(err)
	}
	out := make([]ownershipResult, len(checks))
	for i, k := range checks {
		out[i] = ownershipResult{FileID: k.FileID, Reason: k.Reason}
		if !k.Allowed {
			continue
		}
		o, err := b.offer(ctx, ws, user, p, k)
		if err != nil {
			if i == 0 {
				return balanceError(err)
			}
			// Earlier files already changed, so report instead of failing.
			out[i].Reason = "retry"
			continue
		}
		out[i].Reason, out[i].Ownership = o.Reason, &o
		out[i].OK = o.State == "pending" || o.State == "completed"
	}
	return dtos.OK(c, out)
}

func (b *balanceHandler) owner(ctx context.Context, ws, user uuid.UUID, fn func(*sql.Tx) error) error {
	return b.pools.tx(ctx, ws, user, func(tx *sql.Tx) error {
		if err := balanceOwner(ctx, tx, ws, user); err != nil {
			return err
		}
		return fn(tx)
	})
}
