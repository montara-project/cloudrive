package handlers

import (
	"context"
	"database/sql"
	"errors"
	"slices"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// NewPoolUploads connects smart uploads to the pool configuration.
func NewPoolUploads(a *app.Application) *poolUploads {
	return &poolUploads{db: a.DB, box: a.Repositories.StorageAccount.Box, gate: poolGate{&poolHandler{app: a}}}
}

type poolGate struct{ pools *poolHandler }

func (g poolGate) Scope(c fiber.Ctx) (ws, user, pool uuid.UUID, err error) {
	return g.pools.poolScope(c)
}

func (g poolGate) Candidates(ctx context.Context, ws, user, pool uuid.UUID, folder string) (poolUploadTargets, error) {
	if folder != "" {
		if _, err := parsePoolFolder(folder); err != nil {
			return poolUploadTargets{}, err
		}
	}
	target, list, err := g.pools.candidates(ctx, ws, user, pool, folder)
	if err != nil {
		// candidates answers 502 for a subfolder nobody can open. That is
		// final, not temporary, once every member has lost its access.
		view, e := loadPool(ctx, g.pools.app.DB, ws, pool)
		if status, _ := apperr.From(err); e != nil || status != 502 || slices.ContainsFunc(view.Members, func(m poolMember) bool { return m.usable() || poolMemberUnclear(m) }) {
			return poolUploadTargets{}, err
		}
		return poolUploadTargets{Folder: folder}, nil
	}
	out := poolUploadTargets{Folder: target.FolderID}
	for _, c := range list {
		src, ok := c.Source.(connectors.PoolUploadSource)
		if !ok {
			return out, connectors.ErrNotSupported
		}
		a := poolUploadAccount{ID: c.Account.ID, Epoch: c.Epoch, Name: c.Account.DisplayName, Email: c.Email, Identity: c.PermissionID, Source: src}
		if c.LimitKnown {
			a.Free = &c.Free
		}
		if a.Reserve, err = capacityReserve(ctx, g.pools.app.DB, a.ID, a.Identity); err != nil {
			return out, err
		}
		out.Accounts = append(out.Accounts, a)
	}
	// shortcut: a rate limit seen only on a subfolder is not stored by
	// candidates, expose it there if uploads end early under heavy load.
	view, err := loadPool(ctx, g.pools.app.DB, ws, pool)
	out.Routing = view.Routing
	out.Partial = slices.ContainsFunc(view.Members, poolMemberUnclear)
	return out, err
}

// poolMemberUnclear reports a check that failed without proving anything.
func poolMemberUnclear(m poolMember) bool {
	return m.Status == "quota" || m.Status == "unavailable" || m.Status == "timeout"
}

// Account checks the stored grant before every chunk. A temporary health
// status is not a revocation: Google itself answers the chunk.
func (g poolGate) Account(ctx context.Context, ws, _, pool, account, epoch uuid.UUID) (connectors.PoolUploadSource, error) {
	view, err := loadPool(ctx, g.pools.app.DB, ws, pool)
	if err != nil {
		return nil, err
	}
	i := slices.IndexFunc(view.Members, func(m poolMember) bool { return m.AccountID == account })
	if i < 0 || view.Members[i].Status != "ok" && !poolMemberUnclear(view.Members[i]) {
		return nil, errPoolAccountStale
	}
	accounts, err := g.pools.accounts(ctx, ws)
	if err != nil {
		return nil, err
	}
	i = slices.IndexFunc(accounts, func(a poolAccount) bool { return a.ID == account && a.Epoch == epoch })
	if i < 0 {
		return nil, errPoolAccountStale
	}
	source, err := g.pools.open(ctx, accounts[i])
	if err != nil {
		return nil, err
	}
	src, ok := source.(connectors.PoolUploadSource)
	if !ok {
		return nil, errors.ErrUnsupported
	}
	return src, nil
}

func (g poolGate) Record(ctx context.Context, tx *sql.Tx, e poolUploadEvent) error {
	return recordPoolEvent(ctx, tx, poolEvent{Workspace: e.Workspace, Pool: e.Pool, Account: e.Account, Actor: e.User, Upload: e.Upload,
		Action: e.Action, Reason: e.Reason, FileID: e.FileID, FileName: e.FileName, Size: &e.Size})
}
