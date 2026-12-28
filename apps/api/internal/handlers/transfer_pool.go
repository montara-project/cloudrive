package handlers

import (
	"context"
	"database/sql"
	"errors"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

const (
	transferVirtualPool = "virtual_pool"
	transferSharedPool  = "shared_pool"
)

type transferPoolOpener func(ctx context.Context, a *app.Application, ws, pool uuid.UUID) (connectors.Connector, error)

// transferPlace names a folder of an account, or of a pool as a destination.
type transferPlace struct {
	Account     uuid.UUID `json:"account_id"`
	VirtualPool uuid.UUID `json:"virtual_pool_id"`
	SharedPool  uuid.UUID `json:"shared_pool_id"`
	ID          string    `json:"id"`
	Key         string    `json:"key"`
}

func (p transferPlace) pooled() bool { return p.VirtualPool != uuid.Nil || p.SharedPool != uuid.Nil }

func (p transferPlace) valid() bool {
	named := 0
	for _, id := range []uuid.UUID{p.Account, p.VirtualPool, p.SharedPool} {
		if id != uuid.Nil {
			named++
		}
	}
	return named == 1 && !(p.pooled() && p.ID != "") && (TransferItem{ID: p.ID, Key: p.Key}).valid(true)
}

func (j *TransferJob) place() (p transferPlace) {
	for from, to := range map[*uuid.UUID]*uuid.UUID{j.Destination.AccountID: &p.Account, j.Destination.VirtualPoolID: &p.VirtualPool, j.Destination.SharedPoolID: &p.SharedPool} {
		if from != nil {
			*to = *from
		}
	}
	return p
}

// target opens a destination. A pool has no epoch, so its own ID stands in.
func (t *transferCenter) target(ctx context.Context, ws, user uuid.UUID, p transferPlace, epoch uuid.UUID) (transferEndpoint, error) {
	if !p.pooled() {
		if p.Account == uuid.Nil {
			return transferEndpoint{}, errTransferAccount
		}
		return t.endpoint(ctx, ws, &p.Account, epoch)
	}
	kind, id, table := transferVirtualPool, p.VirtualPool, "virtual_pools"
	if p.SharedPool != uuid.Nil {
		kind, id, table = transferSharedPool, p.SharedPool, "storage_pools"
	}
	ep := transferEndpoint{Pool: true, Epoch: id}
	ep.Account.Provider.Slug = kind
	err := t.db.QueryRowContext(ctx, `SELECT p.name FROM `+table+` p JOIN workspaces w ON w.id=p.workspace_id WHERE p.id=$1 AND p.workspace_id=$2 AND w.deleted_at IS NULL`, id, ws).Scan(&ep.Account.DisplayName)
	if errors.Is(err, sql.ErrNoRows) {
		if epoch == uuid.Nil {
			return ep, apperr.ErrNotFound
		}
		return ep, errTransferAccount
	}
	if err != nil {
		return ep, err
	}
	open := transferPools[kind]
	if open == nil {
		return ep, fiberUnavailable
	}
	if ep.Conn, err = open(WithStorageActor(ctx, user), t.app, ws, id); err != nil {
		return ep, err
	}
	if _, ok := ep.Conn.(connectors.MoverPool); !ok {
		return ep, apperr.New(apperr.KindBadRequest, "This pool does not support transfers.")
	}
	return ep, nil
}

func nullUUID(id uuid.UUID) uuid.NullUUID { return uuid.NullUUID{UUID: id, Valid: id != uuid.Nil} }
