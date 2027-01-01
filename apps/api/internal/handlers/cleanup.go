package handlers

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"strconv"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// RegisterCleanup adds the storage cleanup routes. No worker is needed.
func (h *s3GatewayHandler) RegisterCleanup(v1 fiber.Router, auth fiber.Handler) {
	const base = "/workspaces/:wsId/manager/cleanup"
	v1.Post(base+"/scan", auth, h.cleanupScan)
	v1.Get(base+"/summary", auth, h.cleanupSummary)
	v1.Get(base+"/items", auth, h.cleanupItems)
	v1.Get(base+"/duplicates", auth, h.cleanupDuplicates)
	v1.Get(base+"/folders", auth, h.cleanupFolders)
	v1.Get(base+"/pools", auth, h.cleanupPools)
	v1.Post(base+"/empty", auth, h.cleanupEmptyAction)
	v1.Post(base+"/unhide", auth, h.cleanupUnhide)
	v1.Post(base+"/actions", auth, h.cleanupActions)
	v1.Post(base+"/delete", auth, h.cleanupDelete)
}

const cleanupQueryTimeout = 20 * time.Second

type cleanupOwner struct{ ws, user uuid.UUID }

func (h *s3GatewayHandler) cleanupAccess(c fiber.Ctx, roles ...string) (cleanupOwner, error) {
	c.Set("Cache-Control", "private, no-store")
	user, err := currentUser(c)
	if err != nil {
		return cleanupOwner{}, err
	}
	ws, err := pathID(c, "wsId", "Invalid workspace id")
	if err != nil {
		return cleanupOwner{}, err
	}
	o := cleanupOwner{ws, user}
	return o, h.cleanupAuthorize(c.Context(), o, roles...)
}

func (h *s3GatewayHandler) cleanupAuthorize(ctx context.Context, o cleanupOwner, roles ...string) error {
	workspace, err := h.app.Repositories.Workspace.Get(ctx, o.ws)
	if err != nil {
		return err
	}
	if len(roles) == 0 {
		roles = []string{"owner", "admin"}
	}
	_, err = requireOrgMember(ctx, h.app, workspace.OrganizationID, o.user, roles...)
	return err
}

func (h *s3GatewayHandler) cleanupSource(ctx context.Context, ws, account uuid.UUID) (connectors.CleanupSource, error) {
	_, conn, err := h.googleAccount(ctx, ws, account)
	if err != nil {
		return nil, err
	}
	src, ok := conn.(connectors.CleanupSource)
	if !ok {
		return nil, connectors.ErrNotSupported
	}
	return src, nil
}

type cleanupFilter struct {
	account uuid.NullUUID
	minSize int64
	before  time.Time
	limit   int
	cursor  cleanupCursor
}

// Rows sort by rank descending, then account and key.
type cleanupCursor struct {
	Rank    int64     `json:"r"`
	Account uuid.UUID `json:"a"`
	Key     string    `json:"k"`
	Set     bool      `json:"s"`
}

func (p cleanupCursor) encode() string {
	p.Set = true
	raw, _ := json.Marshal(p)
	return base64.RawURLEncoding.EncodeToString(raw)
}

func cleanupNumber(c fiber.Ctx, name string, fallback, low, high int64) (int64, error) {
	raw := c.Query(name)
	if raw == "" {
		return fallback, nil
	}
	n, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || n < low || n > high {
		return 0, apperr.New(apperr.KindBadRequest, "Invalid %s", name)
	}
	return n, nil
}

func cleanupQuery(c fiber.Ctx, minSize int64, maxLimit int64) (cleanupFilter, error) {
	var f cleanupFilter
	if raw := c.Query("account_id"); raw != "" {
		id, err := uuid.Parse(raw)
		if err != nil {
			return f, apperr.New(apperr.KindBadRequest, "Invalid account id")
		}
		f.account = uuid.NullUUID{UUID: id, Valid: true}
	}
	var err error
	if f.minSize, err = cleanupNumber(c, "min_bytes", minSize, 0, 1<<60); err != nil {
		return f, err
	}
	days, err := cleanupNumber(c, "older_than_days", 365, 1, 36500)
	if err != nil {
		return f, err
	}
	f.before = time.Now().AddDate(0, 0, -int(days))
	limit, err := cleanupNumber(c, "limit", min(50, maxLimit), 1, maxLimit)
	if err != nil {
		return f, err
	}
	f.limit = int(limit)
	if raw := c.Query("cursor"); raw != "" {
		data, err := base64.RawURLEncoding.DecodeString(raw)
		if err != nil || len(data) > 8192 || json.Unmarshal(data, &f.cursor) != nil || !f.cursor.Set {
			return f, apperr.New(apperr.KindBadRequest, "Invalid cursor")
		}
	}
	return f, nil
}

// cleanupRead gives one request a consistent, bounded, read-only snapshot.
func (h *s3GatewayHandler) cleanupRead(ctx context.Context, read func(*sql.Tx) error) error {
	tx, err := h.app.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "SET LOCAL statement_timeout='15s'"); err != nil {
		return err
	}
	return read(tx)
}

type cleanupCount struct {
	Count int64 `json:"count"`
	Bytes int64 `json:"bytes"`
}

type cleanupScanView struct {
	AccountID    uuid.UUID  `json:"account_id"`
	AccountName  string     `json:"account_name"`
	ProviderSlug string     `json:"provider_slug"`
	State        string     `json:"state"`
	Files        int64      `json:"files"`
	Failure      string     `json:"failure"`
	Partial      bool       `json:"partial"`
	StartedAt    *time.Time `json:"started_at"`
	FinishedAt   *time.Time `json:"finished_at"`
}

type cleanupSummaryView struct {
	cleanupScanView
	Large     cleanupCount `json:"large"`
	Old       cleanupCount `json:"old"`
	Orphaned  cleanupCount `json:"orphaned"`
	Trash     cleanupCount `json:"trash"`
	Shortcuts cleanupCount `json:"shortcuts"`
	Empty     cleanupCount `json:"empty"`
}

func (h *s3GatewayHandler) cleanupSummary(c fiber.Ctx) error {
	o, err := h.cleanupAccess(c)
	if err != nil {
		return err
	}
	f, err := cleanupQuery(c, cleanupLarge, 100)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(c.Context(), cleanupQueryTimeout)
	defer cancel()
	accounts := []cleanupSummaryView{}
	var dup struct {
		Groups int64 `json:"groups"`
		cleanupCount
	}
	err = h.cleanupRead(ctx, func(tx *sql.Tx) error {
		scans, err := cleanupScans(ctx, tx, o.ws)
		if err != nil {
			return err
		}
		index := map[uuid.UUID]int{}
		for _, s := range scans {
			if f.account.Valid && f.account.UUID != s.AccountID {
				continue
			}
			index[s.AccountID] = len(accounts)
			accounts = append(accounts, cleanupSummaryView{cleanupScanView: s})
		}
		if err := cleanupTotals(ctx, tx, o.ws, f, func(id uuid.UUID, kind string, n cleanupCount) {
			i, ok := index[id]
			if !ok {
				return
			}
			a := &accounts[i]
			*map[string]*cleanupCount{"large": &a.Large, "old": &a.Old, "orphaned": &a.Orphaned, "trash": &a.Trash, "shortcut": &a.Shortcuts, "empty": &a.Empty}[kind] = n
		}); err != nil {
			return err
		}
		return tx.QueryRowContext(ctx, cleanupOwned+cleanupGroups+`
 SELECT count(*),coalesce(sum(extra),0),coalesce(sum(reclaim),0) FROM groups`, o.ws, f.account, 1).Scan(&dup.Groups, &dup.Count, &dup.Bytes)
	})
	if err != nil {
		return err
	}
	return dtos.OK(c, fiber.Map{"accounts": accounts, "duplicates": dup})
}
