package handlers

import (
	"context"
	"database/sql"
	"errors"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// offer records the request, asks Google and stores what Google then shows.
func (b *balanceHandler) offer(ctx context.Context, ws, user uuid.UUID, p ownershipPair, k ownershipCheck) (balanceOwnership, error) {
	var id uuid.UUID
	err := b.owner(ctx, ws, user, func(tx *sql.Tx) error {
		if err := lockAccounts(ctx, tx, ws, []poolAccount{p.from, p.to}); err != nil {
			return err
		}
		err := tx.QueryRowContext(ctx, `INSERT INTO balance_ownerships(workspace_id,file_id,name,size_bytes,source_account_id,source_identity,destination_account_id,destination_identity,direct,previous_role,created_by)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING RETURNING id`, ws, k.FileID, k.Name, k.Size, p.from.ID, p.fromID.PermissionID,
			p.to.ID, p.toID.PermissionID, p.direct, k.access.Role, user).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return apperr.New(apperr.KindConflict, "This file already has an open ownership transfer")
		}
		return err
	})
	if err != nil {
		return balanceOwnership{}, err
	}
	o, err := loadOwnership(ctx, b.pools.app.DB, ws, id)
	if err != nil {
		return o, err
	}
	return b.settle(ctx, ws, o, p, p.source.BalanceOffer(ctx, k.file, p.toID, k.access, p.direct))
}

// refused is a definite answer: Google did not apply the change. A lost
// connection or an unknown failure is not, so its row stays open.
func refused(err error) bool {
	return errors.Is(err, connectors.ErrDenied) || errors.Is(err, connectors.ErrMissing) || errors.Is(err, connectors.ErrGoogleQuota)
}

// ownershipState reads who owns the file now. settled is false when Google
// shows neither the handover nor an open offer.
func ownershipState(ctx context.Context, o balanceOwnership, p ownershipPair) (state string, settled bool, err error) {
	f, err := p.source.BalanceFile(ctx, o.FileID)
	if errors.Is(err, connectors.ErrMissing) || errors.Is(err, connectors.ErrDenied) {
		// The former owner may have lost access after the handover.
		f, err = p.dest.BalanceFile(ctx, o.FileID)
	}
	if err != nil {
		return "", false, err
	}
	switch f.Owner {
	case o.to:
		return "completed", true, nil
	case o.from:
	default:
		return "failed", true, nil
	}
	access, err := p.source.BalanceAccess(ctx, o.FileID, o.to)
	if err != nil {
		return "", false, err
	}
	if access.Pending {
		return "pending", true, nil
	}
	return "", false, nil
}

// settle stores the live result of a call. cause is that call's error.
func (b *balanceHandler) settle(ctx context.Context, ws uuid.UUID, o balanceOwnership, p ownershipPair, cause error) (balanceOwnership, error) {
	state, settled, err := ownershipState(ctx, o, p)
	reason := ""
	switch {
	case err != nil:
		state, reason = o.State, "unclear"
	case settled && state == "failed":
		reason = "owner_changed"
	case settled && state == "pending" && (o.State == "accepting" || o.State == "canceling"):
		// A read right after the write can still show the old offer.
		if reason = "refused"; !o.stale && !refused(cause) {
			state, reason = o.State, "unclear"
		}
	case settled:
	case o.State == "pending" || o.State == "accepting" && (o.stale || refused(cause)):
		state, reason = "canceled", "withdrawn"
	case o.State == "canceling" && (o.stale || cause == nil):
		state = "canceled"
	case o.State == "requesting" && (o.stale || refused(cause)):
		state, reason = "failed", "refused"
	default:
		state, reason = o.State, "unclear"
	}
	// A result must be stored even when the request ran out of time.
	ctx = context.WithoutCancel(ctx)
	if _, err := b.pools.app.DB.ExecContext(ctx, `UPDATE balance_ownerships SET state=$3,reason=$4,updated_at=now() WHERE id=$1 AND state=$2`, o.ID, o.State, state, reason); err != nil {
		return o, err
	}
	return loadOwnership(ctx, b.pools.app.DB, ws, o.ID)
}

// ownershipStep loads a row, reads both accounts and moves pending to next.
func (b *balanceHandler) ownershipStep(ctx context.Context, ws, user, id uuid.UUID, next string) (balanceOwnership, ownershipPair, error) {
	var o balanceOwnership
	var p ownershipPair
	err := b.owner(ctx, ws, user, func(tx *sql.Tx) (err error) {
		o, err = loadOwnership(ctx, tx, ws, id)
		return err
	})
	if err != nil {
		return o, p, err
	}
	if p, err = b.pair(ctx, ws, o.Source, o.Destination); err != nil {
		return o, p, err
	}
	if p.fromID.PermissionID != o.from || p.toID.PermissionID != o.to {
		return o, p, apperr.New(apperr.KindConflict, "A connected Google account changed. Manage this file in Google Drive.")
	}
	if next == "" {
		return o, p, nil
	}
	err = b.owner(ctx, ws, user, func(tx *sql.Tx) error {
		if err := lockAccounts(ctx, tx, ws, []poolAccount{p.from, p.to}); err != nil {
			return err
		}
		res, err := tx.ExecContext(ctx, `UPDATE balance_ownerships SET state=$2,reason='',updated_at=now() WHERE id=$1 AND state='pending'`, id, next)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil || n == 0 {
			return errors.Join(err, apperr.New(apperr.KindConflict, "This ownership transfer is not waiting for an answer"))
		}
		return nil
	})
	o.State, o.stale = next, false
	return o, p, err
}

func (b *balanceHandler) CheckOwnership(c fiber.Ctx) error {
	ws, user, id, err := b.proposalScope(c)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Context()), balanceTimeout)
	defer cancel()
	o, p, err := b.ownershipStep(ctx, ws, user, id, "")
	if err != nil {
		return balanceError(err)
	}
	switch o.State {
	case "completed", "canceled", "failed":
		return dtos.OK(c, o)
	case "pending":
	default:
		if !o.stale {
			return apperr.New(apperr.KindConflict, "This change is still running. Check again in two minutes.")
		}
	}
	if o, err = b.settle(ctx, ws, o, p, nil); err != nil {
		return balanceError(err)
	}
	return dtos.OK(c, o)
}

func (b *balanceHandler) ownershipConfirm(c fiber.Ctx, word string) (ws, user, id uuid.UUID, err error) {
	if ws, user, id, err = b.proposalScope(c); err != nil || word == "" {
		return
	}
	var req struct {
		Confirm string `json:"confirm"`
	}
	if err = balanceBody(c, &req); err == nil && req.Confirm != word {
		err = apperr.New(apperr.KindBadRequest, "Type %s to confirm", word)
	}
	return
}

// AcceptOwnership is the recipient's separate decision. From here on the file
// uses the recipient's storage.
func (b *balanceHandler) AcceptOwnership(c fiber.Ctx) error {
	ws, user, id, err := b.ownershipConfirm(c, "ACCEPT OWNERSHIP")
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Context()), balanceTimeout)
	defer cancel()
	o, p, err := b.ownershipStep(ctx, ws, user, id, "accepting")
	if err != nil {
		return balanceError(err)
	}
	f, err := p.dest.BalanceFile(ctx, o.FileID)
	if err == nil && f.Owner != o.from {
		err = connectors.ErrDenied
	}
	var access connectors.BalanceAccess
	if err == nil {
		access, err = p.dest.BalanceAccess(ctx, o.FileID, o.to)
	}
	if err == nil && !access.Pending {
		err = connectors.ErrDenied
	}
	if err == nil {
		// The file may have grown since the offer.
		if err = b.link.Hold(ctx, o.ID, ws, o.Destination, max(f.Size, o.Size)); err != nil {
			return b.reopen(ctx, o, err)
		}
	}
	if err != nil {
		if !refused(err) {
			return b.reopen(ctx, o, err)
		}
	} else {
		err = p.dest.BalanceAccept(ctx, f, o.to)
	}
	if o, err = b.settle(ctx, ws, o, p, err); err != nil {
		return balanceError(err)
	}
	// An unclear result keeps the hold until it expires.
	if o.State != "accepting" {
		if err := b.link.Release(context.WithoutCancel(ctx), o.ID, o.State == "completed"); err != nil {
			b.pools.app.Logger.Warn("ownership hold not released", "error", err)
		}
	}
	return dtos.OK(c, o)
}

// reopen returns an offer to pending when Google was never asked.
func (b *balanceHandler) reopen(ctx context.Context, o balanceOwnership, cause error) error {
	reason := "retry"
	if errors.Is(cause, errBalanceFull) {
		reason = "no_space"
	}
	if _, err := b.pools.app.DB.ExecContext(context.WithoutCancel(ctx), `UPDATE balance_ownerships SET state='pending',reason=$2,updated_at=now() WHERE id=$1 AND state='accepting'`, o.ID, reason); err != nil {
		return err
	}
	return balanceError(cause)
}

func (b *balanceHandler) CancelOwnership(c fiber.Ctx) error {
	ws, user, id, err := b.ownershipConfirm(c, "")
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Context()), balanceTimeout)
	defer cancel()
	o, p, err := b.ownershipStep(ctx, ws, user, id, "canceling")
	if err != nil {
		return balanceError(err)
	}
	f, err := p.source.BalanceFile(ctx, o.FileID)
	var access connectors.BalanceAccess
	if err == nil {
		access, err = p.source.BalanceAccess(ctx, o.FileID, o.to)
	}
	if err == nil && access.Pending {
		err = p.source.BalanceWithdraw(ctx, f, o.to, o.previous)
	}
	if o, err = b.settle(ctx, ws, o, p, err); err != nil {
		return balanceError(err)
	}
	return dtos.OK(c, o)
}
