package handlers

import (
	"context"
	"errors"

	"cloudrive/api/internal/app"
	"github.com/google/uuid"
)

// Connects the transfer queue to the engine and to capacity reservations.
func init() {
	newTransferEngine = newMoverEngine
	newTransferHolds = func(a *app.Application) transferHolds {
		return capacityTransferHolds{&s3GatewayHandler{app: a}}
	}
	transferPools[transferSharedPool] = SharedPoolConnector
	transferPools[transferVirtualPool] = VirtualConnector
}

type capacityTransferHolds struct{ h *s3GatewayHandler }

func (c capacityTransferHolds) Free(ctx context.Context, ws, account uuid.UUID) (*int64, error) {
	room, err := c.h.CapacityRoom(ctx, ws, account)
	if err != nil || !room.Known {
		return nil, err
	}
	return &room.Available, nil
}

func (c capacityTransferHolds) Reserve(ctx context.Context, id, ws, account uuid.UUID, bytes int64) error {
	_, err := c.h.ReserveCapacity(ctx, CapacityHold{ID: id, Workspace: ws, Account: account, Bytes: bytes})
	return transferHoldError(err)
}

func (c capacityTransferHolds) Confirm(ctx context.Context, id uuid.UUID) error {
	return transferHoldError(c.h.ConfirmCapacity(ctx, id))
}

func (c capacityTransferHolds) Extend(ctx context.Context, id uuid.UUID) error {
	return c.h.ExtendCapacity(ctx, id)
}

func (c capacityTransferHolds) Finish(ctx context.Context, id uuid.UUID, written bool) error {
	return c.h.FinishCapacity(ctx, id, written)
}

func transferHoldError(err error) error {
	if errors.Is(err, ErrCapacityFull) {
		return errTransferFull
	}
	return err
}
