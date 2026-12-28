package handlers

import (
	"context"
	"errors"

	"github.com/google/uuid"
)

func init() {
	newBalanceLink = func(h *s3GatewayHandler) balanceLink { return balanceCenter{h} }
}

// balanceCenter connects balance with Capacity and the Transfer Center.
type balanceCenter struct{ h *s3GatewayHandler }

func (l balanceCenter) Room(ctx context.Context, ws, account uuid.UUID) (balanceRoom, error) {
	r, err := l.h.CapacityRoom(ctx, ws, account)
	return balanceRoom{Identity: r.Identity, Known: r.Known, Total: r.Total, Used: r.Used, Available: r.Available}, err
}

func (l balanceCenter) Hold(ctx context.Context, id, ws, account uuid.UUID, bytes int64) error {
	_, err := l.h.ReserveCapacity(ctx, CapacityHold{ID: id, Workspace: ws, Account: account, Bytes: bytes})
	if errors.Is(err, ErrCapacityFull) {
		return errBalanceFull
	}
	return err
}

func (l balanceCenter) Release(ctx context.Context, id uuid.UUID, written bool) error {
	return l.h.FinishCapacity(ctx, id, written)
}

func (l balanceCenter) Submit(ctx context.Context, b balanceBatch) (uuid.UUID, error) {
	s := TransferSubmission{Workspace: b.Workspace, User: b.User, Key: b.Key, Origin: "balance", Operation: "move", Source: b.Source,
		Destination: b.Destination, Parent: TransferItem{ID: b.Folder, Folder: true}, FileConflict: "rename", FolderConflict: "skip", Approved: true, MaxBytes: b.Bytes}
	for _, i := range b.Items {
		s.Items = append(s.Items, TransferItem{ID: i.FileID, Size: &i.Size, Checksum: "md5:" + i.MD5})
	}
	return l.h.SubmitTransfer(ctx, s)
}
