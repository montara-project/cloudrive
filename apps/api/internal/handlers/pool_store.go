package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"time"

	"cloudrive/api/internal/lib/apperr"
	"github.com/google/uuid"
)

// Accounts a pool may use: active Google accounts on their default root.
const (
	poolRoot           = ` AND p.slug='google_drive' AND COALESCE(a.settings->>'root_folder_id','') IN ('','root')`
	poolAccountSources = categorySources + poolRoot
)

var errPoolChanged = apperr.New(apperr.KindConflict, "The pool or an account changed during the check. Try again.")

type poolExec interface {
	ExecContext(context.Context, string, ...any) (sql.Result, error)
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

type poolAccount struct {
	accountWithProvider
	Epoch uuid.UUID
}

type poolCapacity struct {
	Total *int64 `json:"total_bytes"`
	Used  *int64 `json:"used_bytes"`
	Free  *int64 `json:"free_bytes"`
}

type poolMember struct {
	poolCapacity
	AccountID    uuid.UUID `json:"account_id"`
	DisplayName  string    `json:"display_name"`
	Email        *string   `json:"email"`
	Role         string    `json:"role"`
	Status       string    `json:"status"`
	CanUpload    bool      `json:"can_upload"`
	CheckedAt    time.Time `json:"checked_at"`
	permissionID string
}

func (m poolMember) usable() bool { return m.Status == "ok" || m.Status == "read_only" }

type poolPerson struct {
	Name  string `json:"name"`
	Email string `json:"email"`
}

type poolView struct {
	ID             uuid.UUID   `json:"id"`
	Name           string      `json:"name"`
	FolderID       string      `json:"folder_id"`
	FolderName     string      `json:"folder_name"`
	FolderOwner    *poolPerson `json:"folder_owner"`
	OwnerAccountID uuid.UUID   `json:"owner_account_id"`
	Health         string      `json:"health"`
	Capacity       struct {
		poolCapacity
		Known   int `json:"known_accounts"`
		Unknown int `json:"unknown_accounts"`
	} `json:"capacity"`
	Routing   poolRouting  `json:"upload_routing"`
	Members   []poolMember `json:"members"`
	CreatedAt time.Time    `json:"created_at"`
	UpdatedAt time.Time    `json:"updated_at"`
}

func (p *poolView) summarize() {
	healthy, usable := 0, 0
	var total, used, free int64
	for _, m := range p.Members {
		if m.Role == "owner" {
			p.OwnerAccountID = m.AccountID
		}
		if m.Status == "ok" {
			healthy++
		}
		if m.usable() {
			usable++
		}
		if !m.usable() || m.Total == nil || m.Used == nil || m.Free == nil {
			p.Capacity.Unknown++
			continue
		}
		p.Capacity.Known++
		total, used, free = total+*m.Total, used+*m.Used, free+*m.Free
	}
	if p.Capacity.Known > 0 {
		p.Capacity.poolCapacity = poolCapacity{&total, &used, &free}
	}
	switch {
	case healthy == len(p.Members):
		p.Health = "healthy"
	case usable > 0:
		p.Health = "degraded"
	default:
		p.Health = "unavailable"
	}
}

// poolGuard serializes against demotion and workspace deletion until tx ends.
func poolGuard(ctx context.Context, tx *sql.Tx, ws, user uuid.UUID) error {
	var allowed bool
	err := tx.QueryRowContext(ctx, `SELECT m.role IN ('owner','admin') FROM workspaces w
 JOIN organization_members m ON m.organization_id=w.organization_id
 WHERE w.id=$1 AND w.deleted_at IS NULL AND m.user_id=$2 FOR SHARE OF m,w`, ws, user).Scan(&allowed)
	if errors.Is(err, sql.ErrNoRows) || err == nil && !allowed {
		return apperr.ErrForbidden
	}
	return err
}

// tx runs fn only while the caller is still an organization owner or admin.
func (h *poolHandler) tx(ctx context.Context, ws, user uuid.UUID, fn func(*sql.Tx) error) error {
	tx, err := h.app.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := poolGuard(ctx, tx, ws, user); err != nil {
		return err
	}
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func lockPool(ctx context.Context, tx *sql.Tx, ws, pool uuid.UUID) error {
	var id uuid.UUID
	err := tx.QueryRowContext(ctx, `SELECT id FROM storage_pools WHERE id=$1 AND workspace_id=$2 FOR UPDATE`, pool, ws).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return apperr.ErrNotFound
	}
	return err
}

// lockAccounts proves that no account was disconnected, reconfigured or moved
// since it was read for the Google call.
func lockAccounts(ctx context.Context, tx *sql.Tx, ws uuid.UUID, accounts []poolAccount) error {
	return lockAccountsFrom(ctx, tx, ws, accounts, poolAccountSources)
}

func lockAccountsFrom(ctx context.Context, tx *sql.Tx, ws uuid.UUID, accounts []poolAccount, sources string) error {
	accounts = slices.Clone(accounts)
	slices.SortFunc(accounts, func(a, b poolAccount) int { return slices.Compare(a.ID[:], b.ID[:]) })
	for _, a := range accounts {
		var id uuid.UUID
		err := tx.QueryRowContext(ctx, "SELECT a.id"+sources+" AND a.workspace_id=$1 AND a.id=$2 AND a.category_epoch=$3 FOR SHARE OF a", ws, a.ID, a.Epoch).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return errPoolChanged
		}
		if err != nil {
			return err
		}
	}
	return nil
}

func (h *poolHandler) accounts(ctx context.Context, ws uuid.UUID) ([]poolAccount, error) {
	return h.accountsFrom(ctx, ws, poolAccountSources)
}

func (h *poolHandler) accountsFrom(ctx context.Context, ws uuid.UUID, sources string) ([]poolAccount, error) {
	rows, err := h.app.DB.QueryContext(ctx, `SELECT a.id,a.display_name,a.account_email,COALESCE(a.settings,'{}'),p.slug,p.protocol,a.category_epoch`+
		sources+" AND a.workspace_id=$1 ORDER BY a.id", ws)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []poolAccount
	for rows.Next() {
		var a poolAccount
		var settings []byte
		if err := rows.Scan(&a.ID, &a.DisplayName, &a.AccountEmail, &settings, &a.Provider.Slug, &a.Provider.Protocol, &a.Epoch); err != nil {
			return nil, err
		}
		a.Settings, a.WorkspaceID = settings, ws
		out = append(out, a)
	}
	return out, rows.Err()
}

// loadPools reads stored state. A nil pool returns every pool of the workspace.
func loadPools(ctx context.Context, q poolExec, ws uuid.UUID, pool *uuid.UUID) ([]poolView, error) {
	rows, err := q.QueryContext(ctx, `SELECT sp.id,sp.name,sp.folder_id,sp.folder_name,sp.folder_owner_name,sp.folder_owner_email,sp.created_at,sp.updated_at,sp.upload_routing,
 m.account_id,m.role,m.permission_id,m.total_bytes,m.used_bytes,m.free_bytes,m.checked_at,a.display_name,a.account_email,
 CASE WHEN a.workspace_id=sp.workspace_id AND `+activeCategoryAccount+poolRoot+` THEN m.status ELSE 'disconnected' END
 FROM storage_pools sp JOIN storage_pool_members m ON m.pool_id=sp.id
 JOIN storage_accounts a ON a.id=m.account_id JOIN providers p ON p.id=a.provider_id
 WHERE sp.workspace_id=$1 AND ($2::uuid IS NULL OR sp.id=$2)
 ORDER BY lower(sp.name),sp.id,m.role DESC,a.display_name,m.account_id`, ws, pool)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []poolView{}
	for rows.Next() {
		var p poolView
		var m poolMember
		var owner poolPerson
		var routing []byte
		if err := rows.Scan(&p.ID, &p.Name, &p.FolderID, &p.FolderName, &owner.Name, &owner.Email, &p.CreatedAt, &p.UpdatedAt, &routing,
			&m.AccountID, &m.Role, &m.permissionID, &m.Total, &m.Used, &m.Free, &m.CheckedAt, &m.DisplayName, &m.Email, &m.Status); err != nil {
			return nil, err
		}
		if !m.usable() {
			m.poolCapacity = poolCapacity{}
		}
		m.CanUpload = m.Status == "ok" && (m.Free == nil || *m.Free > 0)
		if len(out) == 0 || out[len(out)-1].ID != p.ID {
			if owner != (poolPerson{}) {
				p.FolderOwner = &owner
			}
			if err := json.Unmarshal(routing, &p.Routing); err != nil {
				return nil, err
			}
			out = append(out, p)
		}
		last := &out[len(out)-1]
		last.Members = append(last.Members, m)
	}
	for i := range out {
		out[i].summarize()
	}
	return out, rows.Err()
}

func loadPool(ctx context.Context, q poolExec, ws, pool uuid.UUID) (poolView, error) {
	list, err := loadPools(ctx, q, ws, &pool)
	if err != nil {
		return poolView{}, err
	}
	if len(list) == 0 {
		return poolView{}, apperr.ErrNotFound
	}
	return list[0], nil
}

// poolFence is called inside the transaction that commits an upload decision.
// It holds the role, pool, membership and account rows until that tx ends.
func poolFence(ctx context.Context, tx *sql.Tx, ws, user, pool, account, epoch uuid.UUID) error {
	if err := poolGuard(ctx, tx, ws, user); err != nil {
		return err
	}
	var id uuid.UUID
	err := tx.QueryRowContext(ctx, `SELECT sp.id FROM storage_pools sp JOIN storage_pool_members m ON m.pool_id=sp.id
 WHERE sp.id=$1 AND sp.workspace_id=$2 AND m.account_id=$3 AND m.status='ok' FOR SHARE OF sp,m`, pool, ws, account).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return errPoolChanged
	}
	if err != nil {
		return err
	}
	var a poolAccount
	a.ID, a.Epoch = account, epoch
	return lockAccounts(ctx, tx, ws, []poolAccount{a})
}

// poolEvent zero values are stored as NULL. Reason is a code, never provider text.
type poolEvent struct {
	Workspace, Pool                  uuid.UUID
	Account, Actor, Upload           uuid.UUID
	Action, Reason, FileID, FileName string
	Size                             *int64
}

func recordPoolEvent(ctx context.Context, q poolExec, e poolEvent) error {
	id := func(v uuid.UUID) uuid.NullUUID { return uuid.NullUUID{UUID: v, Valid: v != uuid.Nil} }
	if _, err := q.ExecContext(ctx, `INSERT INTO storage_pool_history(workspace_id,pool_id,pool_name,account_id,account_name,actor_id,action,reason,upload_id,file_id,file_name,size_bytes)
 VALUES($1,$2,COALESCE((SELECT name FROM storage_pools WHERE id=$2),''),$3,
 (SELECT COALESCE(NULLIF(account_email,''),display_name) FROM storage_accounts WHERE id=$3),$4,$5,$6,$7,NULLIF($8,''),NULLIF($9,''),$10)`,
		e.Workspace, e.Pool, id(e.Account), id(e.Actor), e.Action, e.Reason, id(e.Upload), e.FileID, e.FileName, e.Size); err != nil {
		return err
	}
	_, err := q.ExecContext(ctx, `DELETE FROM storage_pool_history WHERE pool_id=$1 AND id <=
 (SELECT id FROM storage_pool_history WHERE pool_id=$1 ORDER BY id DESC OFFSET 1000 LIMIT 1)`, e.Pool)
	return err
}
