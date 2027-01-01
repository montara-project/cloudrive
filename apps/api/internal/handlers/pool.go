package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const (
	poolTimeout    = 60 * time.Second
	poolFreshness  = time.Minute
	poolMaxMembers = 50
)

// poolHandler presents one Google folder, shared between connected accounts,
// as one logical folder. It only reads from Google.
type poolHandler struct {
	app *app.Application
	// source replaces the connector registry in tests.
	source func(context.Context, accountWithProvider) (connectors.GooglePoolSource, error)
}

// scope admits organization owners and admins of the workspace in the path.
func (h *poolHandler) scope(c fiber.Ctx) (ws, user uuid.UUID, err error) {
	if user, err = currentUser(c); err != nil {
		return
	}
	if ws, err = pathID(c, "wsId", "Invalid workspace id"); err != nil {
		return
	}
	workspace, err := h.app.Repositories.Workspace.Get(c.Context(), ws)
	if err != nil {
		return
	}
	_, err = requireOrgMember(c.Context(), h.app, workspace.OrganizationID, user, "owner", "admin")
	c.Set(fiber.HeaderCacheControl, "private, no-store")
	return
}

func (h *poolHandler) poolScope(c fiber.Ctx) (ws, user, pool uuid.UUID, err error) {
	if ws, user, err = h.scope(c); err != nil {
		return
	}
	pool, err = pathID(c, "poolId", "Invalid pool id")
	return
}

func (h *poolHandler) List(c fiber.Ctx) error {
	ws, user, err := h.scope(c)
	if err != nil {
		return err
	}
	var pools []poolView
	err = h.tx(c.Context(), ws, user, func(tx *sql.Tx) (err error) {
		pools, err = loadPools(c.Context(), tx, ws, nil)
		return
	})
	if err != nil {
		return err
	}
	return dtos.OK(c, pools)
}

type poolRequest struct {
	Name    *string      `json:"name"`
	Folder  string       `json:"folder"`
	Owner   uuid.UUID    `json:"owner_account_id"`
	Members *[]uuid.UUID `json:"member_account_ids"`
	Routing *poolRouting `json:"upload_routing"`
}

func parsePoolRequest(c fiber.Ctx) (poolRequest, error) {
	var req poolRequest
	if len(c.Body()) > 16384 || json.Unmarshal(c.Body(), &req) != nil {
		return req, apperr.New(apperr.KindBadRequest, "Invalid pool request")
	}
	if req.Name != nil {
		*req.Name = strings.TrimSpace(*req.Name)
		if n := utf8.RuneCountInString(*req.Name); n < 1 || n > 255 || strings.ContainsRune(*req.Name, 0) {
			return req, apperr.New(apperr.KindBadRequest, "Pool name must have 1 to 255 characters")
		}
	}
	if req.Members != nil {
		ids := *req.Members
		slices.SortFunc(ids, func(a, b uuid.UUID) int { return slices.Compare(a[:], b[:]) })
		if ids = slices.Compact(ids); len(ids) >= poolMaxMembers || slices.Contains(ids, uuid.Nil) {
			return req, apperr.New(apperr.KindBadRequest, "Choose fewer than %d valid accounts", poolMaxMembers)
		}
		*req.Members = ids
	}
	if req.Routing != nil {
		routing, err := req.Routing.clean()
		if err != nil {
			return req, err
		}
		req.Routing = &routing
	}
	return req, nil
}

// pick returns the requested eligible accounts in the requested order.
func (h *poolHandler) pick(ctx context.Context, ws uuid.UUID, ids []uuid.UUID) ([]poolAccount, error) {
	all, err := h.accounts(ctx, ws)
	if err != nil {
		return nil, err
	}
	out := make([]poolAccount, 0, len(ids))
	for _, id := range ids {
		i := slices.IndexFunc(all, func(a poolAccount) bool { return a.ID == id })
		if i < 0 {
			return nil, apperr.New(apperr.KindNotFound, "Storage account not found or not eligible")
		}
		out = append(out, all[i])
	}
	return out, nil
}

func ineligible(c poolCheck, reason string) error {
	if s := poolErrorStatus(c.err); c.err != nil && s != "denied" && s != "missing" {
		return driveError(c.err)
	}
	return apperr.New(apperr.KindUnprocessable, "%s %s", accountLabel(c.account.StorageAccount), reason)
}

func insertPoolMember(ctx context.Context, tx *sql.Tx, ws, user, pool uuid.UUID, c poolCheck, role string) error {
	size := c.capacity()
	res, err := tx.ExecContext(ctx, `INSERT INTO storage_pool_members(pool_id,account_id,role,permission_id,status,total_bytes,used_bytes,free_bytes,checked_at)
 VALUES($1,$2,$3,$4,'ok',$5,$6,$7,clock_timestamp()) ON CONFLICT DO NOTHING`,
		pool, c.account.ID, role, c.folder.Account.PermissionID, size.Total, size.Used, size.Free)
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil {
		return err
	} else if n == 0 {
		return apperr.New(apperr.KindConflict, "%s is the same Google user as another member of this pool", accountLabel(c.account.StorageAccount))
	}
	if err := collectAncestry(ctx, tx, c.account.ID); err != nil {
		return err
	}
	return recordPoolEvent(ctx, tx, poolEvent{Workspace: ws, Pool: pool, Account: c.account.ID, Actor: user, Action: "member_added"})
}

const (
	notOwner  = "does not own this folder in My Drive"
	notEditor = "does not have Editor access to this folder"
)

func (h *poolHandler) Create(c fiber.Ctx) error {
	ws, user, err := h.scope(c)
	if err != nil {
		return err
	}
	req, err := parsePoolRequest(c)
	if err != nil {
		return err
	}
	if req.Name == nil || req.Owner == uuid.Nil {
		return apperr.New(apperr.KindBadRequest, "Pool name and owner account are required")
	}
	folder, err := parsePoolFolder(req.Folder)
	if err != nil {
		return err
	}
	ids := []uuid.UUID{req.Owner}
	if req.Members != nil {
		ids = append(ids, slices.DeleteFunc(*req.Members, func(id uuid.UUID) bool { return id == req.Owner })...)
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolTimeout)
	defer cancel()
	accounts, err := h.pick(ctx, ws, ids)
	if err != nil {
		return err
	}
	checks := h.inspect(ctx, accounts, folder)
	owner := checks[0]
	if !owner.canOwn() {
		return ineligible(owner, notOwner)
	}
	for _, check := range checks[1:] {
		// An alias of the owner owns the folder too. Let the insert report it.
		if check.err == nil && check.folder.Account.PermissionID == owner.folder.Account.PermissionID {
			continue
		}
		if !check.canJoin(owner.folder.Account.PermissionID) {
			return ineligible(check, notEditor)
		}
	}
	var pool poolView
	err = h.tx(ctx, ws, user, func(tx *sql.Tx) error {
		if err := lockPoolFolder(ctx, tx, ws, folder); err != nil {
			return err
		}
		if err := lockAccounts(ctx, tx, ws, accounts); err != nil {
			return err
		}
		var id uuid.UUID
		err := tx.QueryRowContext(ctx, `INSERT INTO storage_pools(workspace_id,name,folder_id,folder_name,folder_owner_name,folder_owner_email)
 VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`,
			ws, *req.Name, folder, owner.folder.Name, owner.folder.Owner.Name, owner.folder.Owner.Email).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return apperr.New(apperr.KindConflict, "This folder is already a storage pool in this workspace")
		}
		if err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM storage_pool_disabled WHERE workspace_id=$1 AND folder_id=$2`, ws, folder); err != nil {
			return err
		}
		if err := recordPoolEvent(ctx, tx, poolEvent{Workspace: ws, Pool: id, Actor: user, Action: "created"}); err != nil {
			return err
		}
		for i, check := range checks {
			role := "member"
			if i == 0 {
				role = "owner"
			}
			if err := insertPoolMember(ctx, tx, ws, user, id, check, role); err != nil {
				return err
			}
		}
		pool, err = loadPool(ctx, tx, ws, id)
		return err
	})
	if err != nil {
		return err
	}
	return dtos.Created(c, pool, "Storage pool created")
}

func (h *poolHandler) Get(c fiber.Ctx) error {
	ws, user, id, err := h.poolScope(c)
	if err != nil {
		return err
	}
	var pool poolView
	err = h.tx(c.Context(), ws, user, func(tx *sql.Tx) (err error) {
		pool, err = loadPool(c.Context(), tx, ws, id)
		return
	})
	if err != nil {
		return err
	}
	stale := func(m poolMember) bool {
		return m.Status != "disconnected" && time.Since(m.CheckedAt) > poolFreshness
	}
	if slices.ContainsFunc(pool.Members, stale) {
		return h.refresh(c, ws, user, id)
	}
	return dtos.OK(c, pool)
}

func (h *poolHandler) Refresh(c fiber.Ctx) error {
	ws, user, id, err := h.poolScope(c)
	if err != nil {
		return err
	}
	return h.refresh(c, ws, user, id)
}

func (h *poolHandler) refresh(c fiber.Ctx, ws, user, id uuid.UUID) error {
	ctx, cancel := context.WithTimeout(c.Context(), poolTimeout)
	defer cancel()
	pool, _, err := h.verify(ctx, ws, user, id)
	if err != nil {
		return err
	}
	return dtos.OK(c, pool)
}

func (h *poolHandler) Update(c fiber.Ctx) error {
	ws, user, id, err := h.poolScope(c)
	if err != nil {
		return err
	}
	req, err := parsePoolRequest(c)
	if err != nil {
		return err
	}
	if req.Name == nil && req.Members == nil && req.Routing == nil {
		return apperr.New(apperr.KindBadRequest, "Nothing to update")
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolTimeout)
	defer cancel()
	pool, err := loadPool(ctx, h.app.DB, ws, id)
	if err != nil {
		return err
	}
	var members, added []uuid.UUID
	var checks []poolCheck
	if req.Members != nil {
		var owner string
		for _, m := range pool.Members {
			if m.Role == "owner" {
				owner = m.permissionID
			}
		}
		members = slices.DeleteFunc(*req.Members, func(id uuid.UUID) bool { return id == pool.OwnerAccountID })
		for _, account := range members {
			if !slices.ContainsFunc(pool.Members, func(m poolMember) bool { return m.AccountID == account }) {
				added = append(added, account)
			}
		}
		accounts, err := h.pick(ctx, ws, added)
		if err != nil {
			return err
		}
		checks = h.inspect(ctx, accounts, pool.FolderID)
		for _, check := range checks {
			if check.err == nil && check.folder.Account.PermissionID == owner {
				continue // alias of the owner, reported by the insert
			}
			if !check.canJoin(owner) {
				return ineligible(check, notEditor)
			}
		}
	}
	err = h.tx(ctx, ws, user, func(tx *sql.Tx) error {
		if err := lockPool(ctx, tx, ws, id); err != nil {
			return err
		}
		if req.Name != nil {
			if _, err := tx.ExecContext(ctx, `UPDATE storage_pools SET name=$2,updated_at=now() WHERE id=$1`, id, *req.Name); err != nil {
				return err
			}
			if err := recordPoolEvent(ctx, tx, poolEvent{Workspace: ws, Pool: id, Actor: user, Action: "updated"}); err != nil {
				return err
			}
		}
		if req.Members != nil {
			if err := replacePoolMembers(ctx, tx, ws, user, id, members, checks); err != nil {
				return err
			}
		}
		if req.Routing != nil {
			if err := savePoolRouting(ctx, tx, ws, user, id, *req.Routing); err != nil {
				return err
			}
		}
		pool, err = loadPool(ctx, tx, ws, id)
		return err
	})
	if err != nil {
		return err
	}
	return dtos.OK(c, pool)
}

func replacePoolMembers(ctx context.Context, tx *sql.Tx, ws, user, pool uuid.UUID, members []uuid.UUID, checks []poolCheck) error {
	accounts := make([]poolAccount, len(checks))
	for i, check := range checks {
		accounts[i] = check.account
	}
	if err := lockAccounts(ctx, tx, ws, accounts); err != nil {
		return err
	}
	now, err := loadPool(ctx, tx, ws, pool)
	if err != nil {
		return err
	}
	for _, m := range now.Members {
		if m.Role == "owner" || slices.Contains(members, m.AccountID) {
			continue
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM storage_pool_members WHERE pool_id=$1 AND account_id=$2`, pool, m.AccountID); err != nil {
			return err
		}
		if err := recordPoolEvent(ctx, tx, poolEvent{Workspace: ws, Pool: pool, Account: m.AccountID, Actor: user, Action: "member_removed"}); err != nil {
			return err
		}
	}
	for _, check := range checks {
		if err := insertPoolMember(ctx, tx, ws, user, pool, check, "member"); err != nil {
			return err
		}
	}
	// Another request removed a member this one meant to keep.
	var count int
	if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM storage_pool_members WHERE pool_id=$1 AND role='member'`, pool).Scan(&count); err != nil {
		return err
	}
	if count != len(members) {
		return errPoolChanged
	}
	_, err = tx.ExecContext(ctx, `UPDATE storage_pools SET updated_at=now() WHERE id=$1`, pool)
	return err
}

// Delete removes the Cloudrive configuration. Google is not contacted.
func (h *poolHandler) Delete(c fiber.Ctx) error {
	ws, user, id, err := h.poolScope(c)
	if err != nil {
		return err
	}
	ctx := c.Context()
	err = h.tx(ctx, ws, user, func(tx *sql.Tx) error {
		// Lock folder before the pool row so Delete matches Create/Auto lock order
		// and cannot deadlock on storage_pools' unique (workspace_id, folder_id) index.
		var folderID string
		if err := tx.QueryRowContext(ctx, `SELECT folder_id FROM storage_pools WHERE id=$1 AND workspace_id=$2`, id, ws).Scan(&folderID); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return apperr.ErrNotFound
			}
			return err
		}
		if err := lockPoolFolder(ctx, tx, ws, folderID); err != nil {
			return err
		}
		return disablePool(ctx, tx, ws, user, id, folderID)
	})
	if err != nil {
		return err
	}
	return dtos.OK(c, fiber.Map{"id": id})
}

func disablePool(ctx context.Context, tx *sql.Tx, ws, user, id uuid.UUID, folderID string) error {
	if err := lockPool(ctx, tx, ws, id); err != nil {
		return err
	}
	// Retire abandoned sessions even if no subsequent upload triggers cleanup.
	// Updating first locks out a concurrent resume. A live lease always wins.
	if _, err := tx.ExecContext(ctx, `WITH expired AS (
 UPDATE storage_pool_uploads SET state='failed',reason=CASE WHEN final_md5='' THEN 'expired' ELSE 'unconfirmed' END
 WHERE pool_id=$1 AND state='uploading' AND lease_until<now() AND updated_at<now()-interval '24 hours'
 RETURNING id,pool_id,user_id,account_id,reason,name,size
)
 INSERT INTO storage_pool_history(workspace_id,pool_id,pool_name,account_id,actor_id,action,reason,upload_id,file_name,size_bytes)
 SELECT p.workspace_id,p.id,p.name,e.account_id,e.user_id,'upload_failed',e.reason,e.id,e.name,e.size
 FROM expired e JOIN storage_pools p ON p.id=e.pool_id`, id); err != nil {
		return err
	}
	// Google could still finish these files after their session row is gone.
	var uploading bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM storage_pool_uploads WHERE pool_id=$1 AND state='uploading')`, id).Scan(&uploading); err != nil {
		return err
	}
	if uploading {
		return apperr.New(apperr.KindConflict, "Finish or cancel the active uploads in this pool first")
	}
	var bucket string
	err := tx.QueryRowContext(ctx, `SELECT name FROM s3_buckets WHERE shared_pool_id=$1 LIMIT 1`, id).Scan(&bucket)
	if err == nil {
		return apperr.New(apperr.KindConflict, "The S3 bucket %s still uses this pool. Remove that bucket first.", bucket)
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	var lockedFolderID, name string
	if err := tx.QueryRowContext(ctx, `SELECT folder_id,name FROM storage_pools WHERE id=$1 AND workspace_id=$2`, id, ws).Scan(&lockedFolderID, &name); err != nil {
		return err
	}
	if lockedFolderID != folderID {
		return errPoolChanged
	}
	if err := hideFolder(ctx, tx, ws, user, folderID, name); err != nil {
		return err
	}
	if err := recordPoolEvent(ctx, tx, poolEvent{Workspace: ws, Pool: id, Actor: user, Action: "deleted"}); err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `DELETE FROM storage_pools WHERE id=$1`, id)
	return err
}

func hideFolder(ctx context.Context, tx *sql.Tx, ws, user uuid.UUID, folderID, name string) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO storage_pool_disabled(workspace_id,folder_id,name,disabled_by,disabled_at)
 VALUES($1,$2,$3,$4,now())
 ON CONFLICT (workspace_id,folder_id) DO UPDATE SET name=EXCLUDED.name,disabled_by=EXCLUDED.disabled_by,disabled_at=now()`,
		ws, folderID, name, user)
	return err
}
