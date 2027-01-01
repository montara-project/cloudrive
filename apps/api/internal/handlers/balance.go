package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const balanceTimeout = 2 * time.Minute

// errBalanceFull is a definite answer: the bytes do not fit above the reserve.
var errBalanceFull = errors.New("destination has no room above its reserve")

// balanceRoom is a live quota reading. Identity names the quota's owner.
type balanceRoom struct {
	Identity               string
	Known                  bool
	Total, Used, Available int64 // Available is after reserve and pending bytes
}

// balanceBatch becomes one move job. The same Key always carries the same files.
type balanceBatch struct {
	Key, Workspace, User, Source, Destination uuid.UUID
	Folder                                    string
	Items                                     []balanceBatchItem
	Bytes                                     int64
}

// balanceBatchItem carries what was approved, so the transfer can compare it.
type balanceBatchItem struct {
	FileID, MD5 string
	Size        int64
}

// balanceLink connects the capacity and transfer features.
type balanceLink interface {
	Room(ctx context.Context, ws, account uuid.UUID) (balanceRoom, error)
	Hold(ctx context.Context, id, ws, account uuid.UUID, bytes int64) error
	Release(ctx context.Context, id uuid.UUID, written bool) error
	Submit(ctx context.Context, batch balanceBatch) (uuid.UUID, error)
}

// newBalanceLink is set by balance_link.go. Without it every request that
// needs capacity or transfer fails instead of guessing.
var newBalanceLink func(*s3GatewayHandler) balanceLink

type balanceHandler struct {
	pools *poolHandler
	link  balanceLink
	open  func(context.Context, poolAccount) (connectors.GoogleBalanceSource, error)
}

func newBalance(h *s3GatewayHandler) *balanceHandler {
	b := &balanceHandler{pools: &poolHandler{app: h.app}, link: balanceUnlinked{}}
	if newBalanceLink != nil {
		b.link = newBalanceLink(h)
	}
	b.open = func(ctx context.Context, a poolAccount) (connectors.GoogleBalanceSource, error) {
		conn, err := h.driveConnector(ctx, a.accountWithProvider)
		if err != nil {
			return nil, err
		}
		source, ok := conn.(connectors.GoogleBalanceSource)
		if !ok {
			return nil, connectors.ErrNotSupported
		}
		return source, nil
	}
	return b
}

type balanceUnlinked struct{}

var errBalanceUnlinked = apperr.New(apperr.KindBadGateway, "Capacity or Transfer Center is not available")

func (balanceUnlinked) Room(context.Context, uuid.UUID, uuid.UUID) (balanceRoom, error) {
	return balanceRoom{}, errBalanceUnlinked
}
func (balanceUnlinked) Hold(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, int64) error {
	return errBalanceUnlinked
}
func (balanceUnlinked) Release(context.Context, uuid.UUID, bool) error { return errBalanceUnlinked }
func (balanceUnlinked) Submit(context.Context, balanceBatch) (uuid.UUID, error) {
	return uuid.Nil, errBalanceUnlinked
}

// RegisterBalance mounts the rebalance and ownership API.
func (h *s3GatewayHandler) RegisterBalance(v1 fiber.Router, auth fiber.Handler) {
	newBalance(h).register(v1, auth)
}

func (b *balanceHandler) register(v1 fiber.Router, auth fiber.Handler) {
	const path = "/workspaces/:wsId/manager/balance"
	v1.Get(path+"/policies", auth, b.Policies)
	v1.Put(path+"/policies/:accountId", auth, b.SavePolicy)
	v1.Get(path+"/proposals", auth, b.Proposals)
	v1.Post(path+"/proposals", auth, b.Propose)
	v1.Get(path+"/proposals/:id", auth, b.Proposal)
	v1.Post(path+"/proposals/:id/approve", auth, b.Approve)
	v1.Post(path+"/proposals/:id/dismiss", auth, b.Dismiss)
	v1.Get(path+"/ownership", auth, b.Ownerships)
	v1.Post(path+"/ownership/preview", auth, b.PreviewOwnership)
	v1.Post(path+"/ownership", auth, b.OfferOwnership)
	v1.Post(path+"/ownership/:id/check", auth, b.CheckOwnership)
	v1.Post(path+"/ownership/:id/accept", auth, b.AcceptOwnership)
	v1.Post(path+"/ownership/:id/cancel", auth, b.CancelOwnership)
}

func balanceBody(c fiber.Ctx, out any) error {
	if len(c.Body()) > 64<<10 || json.Unmarshal(c.Body(), out) != nil {
		return apperr.New(apperr.KindBadRequest, "Invalid request body")
	}
	return nil
}

// uuidJSON passes a list of IDs as one parameter. A nil list becomes [].
func uuidJSON(ids []uuid.UUID) string {
	raw, _ := json.Marshal(append([]uuid.UUID{}, ids...))
	return string(raw)
}

// balanceOwner limits ownership changes to organization owners, as the
// existing sharing dialog does. The role stays locked until tx ends.
func balanceOwner(ctx context.Context, tx *sql.Tx, ws, user uuid.UUID) error {
	var ok bool
	err := tx.QueryRowContext(ctx, `SELECT m.role='owner' FROM workspaces w JOIN organization_members m ON m.organization_id=w.organization_id
 WHERE w.id=$1 AND w.deleted_at IS NULL AND m.user_id=$2 FOR SHARE OF m,w`, ws, user).Scan(&ok)
	if err == nil && !ok || errors.Is(err, sql.ErrNoRows) {
		return apperr.New(apperr.KindForbidden, "Only an organization owner can change file ownership")
	}
	return err
}

type balancePolicy struct {
	Account      uuid.UUID   `json:"account_id"`
	Name         string      `json:"account_name"`
	Email        *string     `json:"email"`
	Enabled      bool        `json:"enabled"`
	Hours        int         `json:"interval_hours"`
	Trigger      int64       `json:"trigger_percent"`
	Target       int64       `json:"target_percent"`
	MinSize      int64       `json:"min_size_bytes"`
	MinAge       int         `json:"min_age_days"`
	MaxItems     int         `json:"max_items"`
	Destinations []uuid.UUID `json:"destination_account_ids"`
	Shared       string      `json:"shared_files"`
	// Archive makes this an archive rule: it moves every matching file there
	// and ignores the levels, Destinations and Shared.
	Archive     *uuid.UUID `json:"archive_target_account_id"`
	ArchiveName *string    `json:"archive_target_name"`
	Types       []string   `json:"archive_types"`
	NextAt      *time.Time `json:"next_run_at"`
	LastAt      *time.Time `json:"last_run_at"`
	LastResult  string     `json:"last_result"`
	UpdatedAt   *time.Time `json:"updated_at"`
}

func (p balancePolicy) valid() bool {
	return p.Hours >= 6 && p.Hours <= 720 && p.Trigger >= 50 && p.Trigger <= 99 && p.Target >= 10 && p.Target < p.Trigger &&
		p.MinSize >= 1<<20 && p.MinAge >= 0 && p.MinAge <= 3650 && p.MaxItems >= 1 && p.MaxItems <= 100 &&
		len(p.Destinations) <= 100 && slices.Contains([]string{"ownership", "copy", "skip"}, p.Shared)
}

// loadPolicies returns one row per eligible account, with the defaults for
// accounts that have no saved policy.
func loadPolicies(ctx context.Context, q poolExec, ws uuid.UUID) ([]balancePolicy, error) {
	rows, err := q.QueryContext(ctx, `SELECT a.id,a.display_name,a.account_email,COALESCE(b.enabled,false),COALESCE(b.interval_hours,24),
 COALESCE(b.trigger_percent,80),COALESCE(b.target_percent,70),COALESCE(b.min_size_bytes,104857600),COALESCE(b.min_age_days,180),
 COALESCE(b.max_items,50),to_json(COALESCE(b.destinations,'{}')),COALESCE(b.shared_files,'ownership'),
 b.archive_target_account_id,COALESCE(NULLIF(t.account_email,''),t.display_name),to_json(COALESCE(b.archive_types,'{}')),
 CASE WHEN b.enabled THEN b.next_at END,b.last_at,COALESCE(b.last_result,''),b.updated_at
 FROM (SELECT a.* `+poolAccountSources+` AND a.workspace_id=$1) a
 LEFT JOIN balance_policies b ON b.account_id=a.id AND b.workspace_id=$1
 LEFT JOIN storage_accounts t ON t.id=b.archive_target_account_id ORDER BY lower(a.display_name),a.id`, ws)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []balancePolicy{}
	for rows.Next() {
		var p balancePolicy
		var ids, types []byte
		if err := rows.Scan(&p.Account, &p.Name, &p.Email, &p.Enabled, &p.Hours, &p.Trigger, &p.Target, &p.MinSize, &p.MinAge,
			&p.MaxItems, &ids, &p.Shared, &p.Archive, &p.ArchiveName, &types, &p.NextAt, &p.LastAt, &p.LastResult, &p.UpdatedAt); err != nil {
			return nil, err
		}
		if err := errors.Join(json.Unmarshal(ids, &p.Destinations), json.Unmarshal(types, &p.Types)); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (b *balanceHandler) Policies(c fiber.Ctx) error {
	ws, _, err := b.pools.scope(c)
	if err != nil {
		return err
	}
	list, err := loadPolicies(c.Context(), b.pools.app.DB, ws)
	if err != nil {
		return err
	}
	return dtos.OK(c, list)
}

func (b *balanceHandler) SavePolicy(c fiber.Ctx) error {
	ws, user, err := b.pools.scope(c)
	if err != nil {
		return err
	}
	account, err := pathID(c, "accountId", "Invalid account id")
	if err != nil {
		return err
	}
	var p balancePolicy
	if err := balanceBody(c, &p); err != nil {
		return err
	}
	types, ok := cleanFileTypes(p.Types)
	if p.Archive == nil {
		types = []string{}
	}
	if !ok || !p.valid() || slices.Contains(p.Destinations, account) || p.Archive != nil && *p.Archive == account {
		return apperr.New(apperr.KindBadRequest, "Invalid rebalance policy")
	}
	var saved balancePolicy
	err = b.pools.tx(c.Context(), ws, user, func(tx *sql.Tx) error {
		list, err := loadPolicies(c.Context(), tx, ws)
		if err != nil {
			return err
		}
		for _, id := range append(slices.Clone(p.Destinations), account) {
			if !slices.ContainsFunc(list, func(p balancePolicy) bool { return p.Account == id }) {
				return apperr.New(apperr.KindNotFound, "Google account not found in this workspace")
			}
		}
		if p.Archive != nil {
			var found bool
			if err := tx.QueryRowContext(c.Context(), "SELECT EXISTS(SELECT 1"+balanceAccountSources+" AND a.workspace_id=$1 AND a.id=$2)", ws, *p.Archive).Scan(&found); err != nil {
				return err
			}
			if !found {
				return apperr.New(apperr.KindNotFound, "Archive account not found in this workspace")
			}
		}
		rawTypes, err := json.Marshal(types)
		if err != nil {
			return err
		}
		if _, err := tx.ExecContext(c.Context(), `INSERT INTO balance_policies(account_id,workspace_id,enabled,interval_hours,trigger_percent,
 target_percent,min_size_bytes,min_age_days,max_items,destinations,shared_files,updated_by,archive_target_account_id,archive_types)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,ARRAY(SELECT jsonb_array_elements_text($10::jsonb)::uuid),$11,$12,$13,ARRAY(SELECT jsonb_array_elements_text($14::jsonb)))
 ON CONFLICT(account_id) DO UPDATE SET workspace_id=excluded.workspace_id,enabled=excluded.enabled,interval_hours=excluded.interval_hours,
 trigger_percent=excluded.trigger_percent,target_percent=excluded.target_percent,min_size_bytes=excluded.min_size_bytes,
 min_age_days=excluded.min_age_days,max_items=excluded.max_items,destinations=excluded.destinations,shared_files=excluded.shared_files,
 archive_target_account_id=excluded.archive_target_account_id,archive_types=excluded.archive_types,updated_by=excluded.updated_by,updated_at=now(),next_at=now()`,
			account, ws, p.Enabled, p.Hours, p.Trigger, p.Target, p.MinSize, p.MinAge, p.MaxItems, uuidJSON(p.Destinations), p.Shared, user, p.Archive, string(rawTypes)); err != nil {
			return err
		}
		if list, err = loadPolicies(c.Context(), tx, ws); err != nil {
			return err
		}
		saved = list[slices.IndexFunc(list, func(p balancePolicy) bool { return p.Account == account })]
		return nil
	})
	if err != nil {
		return err
	}
	return dtos.OK(c, saved)
}
