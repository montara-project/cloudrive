package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"slices"
	"strings"
	"unicode/utf8"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const (
	virtualMaxMembers = 50
	virtualMaxRules   = 100
	virtualMaxReserve = 5 << 40
)

type virtualAPI struct {
	app *app.Application
	// open is VirtualConnector, replaced in tests.
	open func(context.Context, *app.Application, uuid.UUID, uuid.UUID) (connectors.Connector, error)
	// members is virtualMembers, which asks the providers.
	members func(context.Context, *app.Application, uuid.UUID, uuid.UUID) ([]virtualMemberUse, error)
}

func RegisterVirtualPools(v1 fiber.Router, a *app.Application, auth fiber.Handler) {
	(&virtualAPI{app: a, open: VirtualConnector, members: virtualMembers}).register(v1.Group("/workspaces"), auth)
}

func (h *virtualAPI) register(r fiber.Router, auth fiber.Handler) {
	const path = "/:wsId/virtual-pools"
	r.Get(path, auth, h.List)
	r.Post(path, auth, h.Create)
	r.Get(path+"/:poolId", auth, h.Get)
	r.Patch(path+"/:poolId", auth, h.Update)
	r.Delete(path+"/:poolId", auth, h.Delete)
	r.Get(path+"/:poolId/files", auth, h.Files)
	r.Delete(path+"/:poolId/files", auth, h.DeleteFile)
	r.Put(path+"/:poolId/upload", auth, h.Upload)
	const uploads = path + "/:poolId/uploads"
	r.Post(uploads, auth, h.startSession)
	r.Get(uploads+"/:id", auth, h.session)
	r.Put(uploads+"/:id/chunk", auth, h.session)
	r.Delete(uploads+"/:id", auth, h.session)
	r.Get(path+"/:poolId/download", auth, h.Download)
	r.Get(path+"/:poolId/media-url", auth, h.MediaURL)
	r.Get(path+"/:poolId/media", MediaAuthorization(h.app.Config.App.Secret), h.Download)
}

// reader admits every member of the workspace's organization.
func (h *virtualAPI) reader(c fiber.Ctx) (uuid.UUID, error) {
	c.Set(fiber.HeaderCacheControl, "private, no-store")
	return (&s3GatewayHandler{app: h.app}).driveWorkspace(c)
}

type virtualRuleInput struct {
	Prefix     string    `json:"prefix,omitempty"`
	Extensions []string  `json:"extensions,omitempty"`
	MinBytes   *int64    `json:"min_bytes,omitempty"`
	MaxBytes   *int64    `json:"max_bytes,omitempty"`
	AccountID  uuid.UUID `json:"account_id"`
}

type virtualMemberInput struct {
	AccountID uuid.UUID `json:"account_id"`
	Priority  *int32    `json:"priority"`
	Reserve   int64     `json:"reserve_bytes"`
	Limit     *int64    `json:"limit_bytes"`
}

type virtualPoolInput struct {
	Name    *string               `json:"name"`
	Policy  *string               `json:"policy"`
	Rules   *[]virtualRuleInput   `json:"rules"`
	Members *[]virtualMemberInput `json:"members"`
}

func badVirtual(format string, args ...any) error {
	return apperr.New(apperr.KindBadRequest, format, args...)
}

func parseVirtualPool(c fiber.Ctx) (virtualPoolInput, error) {
	var in virtualPoolInput
	if len(c.Body()) > 64<<10 || json.Unmarshal(c.Body(), &in) != nil {
		return in, badVirtual("Invalid pool request")
	}
	return in, in.normalize()
}

func (in *virtualPoolInput) normalize() error {
	if in.Name != nil {
		*in.Name = strings.TrimSpace(*in.Name)
		if n := utf8.RuneCountInString(*in.Name); n < 1 || n > 255 || strings.ContainsRune(*in.Name, 0) {
			return badVirtual("Pool name must have 1 to 255 characters")
		}
	}
	if in.Policy != nil && !slices.Contains([]string{"priority", "most_free", "round_robin", "rules"}, *in.Policy) {
		return badVirtual("Unknown placement policy")
	}
	if in.Members != nil {
		seen := map[uuid.UUID]bool{}
		for i := range *in.Members {
			m := &(*in.Members)[i]
			if m.AccountID == uuid.Nil || seen[m.AccountID] {
				return badVirtual("Every member needs a different account")
			}
			seen[m.AccountID] = true
			if m.Priority == nil {
				position := int32(i)
				m.Priority = &position
			}
			if *m.Priority < 0 || m.Reserve < 0 || m.Reserve > virtualMaxReserve || m.Limit != nil && *m.Limit <= 0 {
				return badVirtual("Invalid priority, reserve or limit")
			}
		}
		if n := len(seen); n < 1 || n > virtualMaxMembers {
			return badVirtual("Choose 1 to %d accounts", virtualMaxMembers)
		}
	}
	if in.Rules != nil {
		if len(*in.Rules) > virtualMaxRules {
			return badVirtual("Use at most %d rules", virtualMaxRules)
		}
		if *in.Rules == nil { // "rules": [] and an absent list both store []
			*in.Rules = []virtualRuleInput{}
		}
		for i := range *in.Rules {
			if err := (*in.Rules)[i].normalize(); err != nil {
				return err
			}
		}
	}
	return nil
}

func (r *virtualRuleInput) normalize() error {
	if len(r.Prefix) > virtualMaxKey || strings.HasPrefix(r.Prefix, "/") || strings.ContainsRune(r.Prefix, 0) || len(r.Extensions) > 100 {
		return badVirtual("Invalid rule prefix or extensions")
	}
	for i, ext := range r.Extensions {
		ext = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(ext), "."))
		if ext == "" || len(ext) > 32 || strings.ContainsAny(ext, "/\x00") {
			return badVirtual("Invalid rule extension")
		}
		r.Extensions[i] = ext
	}
	if r.MinBytes != nil && *r.MinBytes < 0 || r.MaxBytes != nil && *r.MaxBytes < 0 ||
		r.MinBytes != nil && r.MaxBytes != nil && *r.MinBytes > *r.MaxBytes {
		return badVirtual("Invalid rule size range")
	}
	return nil
}

func (h *virtualAPI) List(c fiber.Ctx) error {
	ws, err := h.reader(c)
	if err != nil {
		return err
	}
	pools, err := loadVirtualPools(c.Context(), h.app.DB, ws, nil)
	if err != nil {
		return err
	}
	return dtos.OK(c, pools)
}

func (h *virtualAPI) Get(c fiber.Ctx) error {
	ws, err := h.reader(c)
	if err != nil {
		return err
	}
	id, err := pathID(c, "poolId", "Invalid pool id")
	if err != nil {
		return err
	}
	pool, err := loadVirtualPool(c.Context(), h.app.DB, ws, id)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolTimeout)
	defer cancel()
	live, err := h.members(ctx, h.app, ws, id)
	if err != nil {
		return virtualError(err)
	}
	for i := range pool.Members {
		m := &pool.Members[i]
		for _, use := range live {
			if use.AccountID == m.AccountID && m.Status == "ok" {
				m.Free = use.Free
				if use.Status == "unavailable" {
					m.Status = use.Status
				}
			}
		}
	}
	return dtos.OK(c, pool)
}

func (h *virtualAPI) Create(c fiber.Ctx) error {
	pools := &poolHandler{app: h.app}
	ws, user, err := pools.scope(c)
	if err != nil {
		return err
	}
	in, err := parseVirtualPool(c)
	if err != nil {
		return err
	}
	if in.Name == nil || in.Members == nil {
		return badVirtual("Pool name and members are required")
	}
	var pool virtualPoolView
	err = pools.tx(c.Context(), ws, user, func(tx *sql.Tx) (err error) {
		var id uuid.UUID
		if err = tx.QueryRowContext(c.Context(), `INSERT INTO virtual_pools(workspace_id,name) VALUES($1,$2) RETURNING id`, ws, *in.Name).Scan(&id); err != nil {
			return err
		}
		pool, err = saveVirtualPool(c.Context(), tx, ws, id, in)
		return err
	})
	if err != nil {
		return virtualConflict(err)
	}
	return dtos.Created(c, pool, "Virtual pool created")
}

func (h *virtualAPI) Update(c fiber.Ctx) error {
	pools := &poolHandler{app: h.app}
	ws, user, id, err := pools.poolScope(c)
	if err != nil {
		return err
	}
	in, err := parseVirtualPool(c)
	if err != nil {
		return err
	}
	if in == (virtualPoolInput{}) {
		return badVirtual("Nothing to update")
	}
	var pool virtualPoolView
	err = pools.tx(c.Context(), ws, user, func(tx *sql.Tx) (err error) {
		pool, err = saveVirtualPool(c.Context(), tx, ws, id, in)
		return err
	})
	if err != nil {
		return virtualConflict(err)
	}
	return dtos.OK(c, pool)
}

// Delete removes an empty pool. Foreign keys refuse it while files, uploads,
// buckets or transfers still use it.
func (h *virtualAPI) Delete(c fiber.Ctx) error {
	pools := &poolHandler{app: h.app}
	ws, user, id, err := pools.poolScope(c)
	if err != nil {
		return err
	}
	err = pools.tx(c.Context(), ws, user, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(c.Context(), `DELETE FROM virtual_pools WHERE id=$1 AND workspace_id=$2`, id, ws)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil {
			return err
		} else if n == 0 {
			return apperr.ErrNotFound
		}
		return nil
	})
	if err != nil {
		return virtualConflict(err)
	}
	return dtos.OK(c, fiber.Map{"id": id})
}
