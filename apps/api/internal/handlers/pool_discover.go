package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func personOf(p connectors.PoolIdentity) *poolPerson {
	if p.Name == "" && p.Email == "" {
		return nil
	}
	return &poolPerson{p.Name, p.Email}
}

// Folders suggests shared folders visible to one account.
func (h *poolHandler) Folders(c fiber.Ctx) error {
	ws, user, err := h.scope(c)
	if err != nil {
		return err
	}
	id, err := uuid.Parse(c.Query("account_id"))
	if err != nil {
		return apperr.New(apperr.KindBadRequest, "Invalid account id")
	}
	token := c.Query("page_token")
	if len(token) > 4096 {
		return apperr.New(apperr.KindBadRequest, "Invalid page token")
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolGoogleTimeout)
	defer cancel()
	accounts, err := h.pick(ctx, ws, []uuid.UUID{id})
	if err != nil {
		return err
	}
	source, err := h.open(ctx, accounts[0])
	if err != nil {
		return driveError(err)
	}
	page, err := source.PoolDiscover(ctx, token)
	if errors.Is(err, connectors.ErrCategoryCursor) {
		return apperr.New(apperr.KindConflict, "The folder list expired. Start again.")
	}
	if err != nil {
		return driveError(err)
	}
	type folder struct {
		ID        string      `json:"folder_id"`
		Name      string      `json:"name"`
		Owner     *poolPerson `json:"owner"`
		OwnedByMe bool        `json:"owned_by_me"`
	}
	out := []folder{}
	for _, f := range page.Items {
		out = append(out, folder{f.ID, f.Name, personOf(f.Owner), f.OwnedByMe})
	}
	if err := h.tx(c.Context(), ws, user, func(tx *sql.Tx) error { return lockAccounts(c.Context(), tx, ws, accounts) }); err != nil {
		return err
	}
	return dtos.List(c, out, dtos.Metadata{"next_page_token": page.Next})
}

type poolDiscovery struct {
	poolCapacity
	AccountID      uuid.UUID  `json:"account_id"`
	DisplayName    string     `json:"display_name"`
	Email          *string    `json:"email"`
	OwnedByMe      bool       `json:"owned_by_me"`
	CanAdd         bool       `json:"can_add"`
	CanList        bool       `json:"can_list"`
	Status         string     `json:"status"`
	EligibleOwner  bool       `json:"eligible_owner"`
	EligibleMember bool       `json:"eligible_member"`
	DuplicateOf    *uuid.UUID `json:"duplicate_of"`
}

// Discover asks every eligible account whether it can really open the folder.
func (h *poolHandler) Discover(c fiber.Ctx) error {
	ws, user, err := h.scope(c)
	if err != nil {
		return err
	}
	folder, err := parsePoolFolder(c.Query("folder"))
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolTimeout)
	defer cancel()
	accounts, err := h.accounts(ctx, ws)
	if err != nil {
		return err
	}
	name, out, seen := "", []poolDiscovery{}, map[string]uuid.UUID{}
	for _, check := range h.inspect(ctx, accounts, folder) {
		a, f := check.account, check.folder
		d := poolDiscovery{poolCapacity: check.capacity(), AccountID: a.ID, DisplayName: a.DisplayName, Email: a.AccountEmail}
		if check.err != nil {
			d.Status = poolErrorStatus(check.err)
			out = append(out, d)
			continue
		}
		name = f.Name
		d.OwnedByMe, d.CanAdd, d.CanList = f.OwnedByMe, f.CanAddChildren, f.CanListChildren
		d.EligibleOwner, d.EligibleMember = check.canOwn(), check.canJoin(f.Owner.PermissionID)
		switch {
		case !d.CanList:
			d.Status = "denied"
		case !d.CanAdd:
			d.Status = "read_only"
		default:
			d.Status = "ok"
		}
		if first, ok := seen[f.Account.PermissionID]; ok {
			d.DuplicateOf = &first
		} else {
			seen[f.Account.PermissionID] = a.ID
		}
		out = append(out, d)
	}
	if err := h.tx(ctx, ws, user, func(tx *sql.Tx) error { return lockAccounts(ctx, tx, ws, accounts) }); err != nil {
		return err
	}
	return dtos.OK(c, fiber.Map{"folder_id": folder, "folder_name": name, "accounts": out})
}

func (h *poolHandler) History(c fiber.Ctx) error {
	ws, user, err := h.scope(c)
	if err != nil {
		return err
	}
	page, err := strconv.ParseInt(c.Query("page", "1"), 10, 32)
	if err != nil || page < 1 {
		return apperr.New(apperr.KindBadRequest, "Invalid page")
	}
	var pool *uuid.UUID
	if raw := c.Query("pool_id"); raw != "" {
		id, err := uuid.Parse(raw)
		if err != nil {
			return apperr.New(apperr.KindBadRequest, "Invalid pool id")
		}
		pool = &id
	}
	var data json.RawMessage
	var total int
	err = h.tx(c.Context(), ws, user, func(tx *sql.Tx) error {
		return tx.QueryRowContext(c.Context(), `WITH events AS (
 SELECT * FROM storage_pool_history WHERE workspace_id=$1 AND ($2::uuid IS NULL OR pool_id=$2)
 ), page AS (SELECT * FROM events ORDER BY id DESC LIMIT 20 OFFSET $3)
 SELECT (SELECT count(*) FROM events),coalesce((SELECT jsonb_agg(jsonb_build_object(
 'id',e.id,'pool_id',e.pool_id,'pool_name',e.pool_name,'account_id',e.account_id,'account_name',e.account_name,
 'actor_name',coalesce(nullif(concat_ws(' ',nullif(u.first_name,''),u.last_name),''),u.email),'action',e.action,'reason',nullif(e.reason,''),
 'file_id',e.file_id,'file_name',e.file_name,'size_bytes',e.size_bytes,'upload_id',e.upload_id,'created_at',e.created_at) ORDER BY e.id DESC)
 FROM page e LEFT JOIN users u ON u.id=e.actor_id),'[]'::jsonb)`, ws, pool, (page-1)*20).Scan(&total, &data)
	})
	if err != nil {
		return err
	}
	return dtos.Response(c, fiber.StatusOK, data, dtos.Metadata{"total": total}, "")
}
