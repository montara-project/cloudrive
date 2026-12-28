package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"
	"time"

	"cloudrive/api/internal/lib/apperr"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type categoryCommand struct {
	AccountID uuid.UUID `json:"account_id"`
	Action    string    `json:"action"`
}

func (h *s3GatewayHandler) DriveCategoryControl(c fiber.Ctx) error {
	ws, err := h.driveWorkspace(c)
	if err != nil {
		return err
	}
	user, _ := currentUser(c)
	var cmd categoryCommand
	if json.Unmarshal(c.Body(), &cmd) != nil || cmd.AccountID == uuid.Nil {
		return apperr.New(apperr.KindBadRequest, "Invalid account")
	}
	switch cmd.Action {
	case "pause", "resume", "sync", "retry", "reindex":
	default:
		return apperr.New(apperr.KindBadRequest, "Invalid action")
	}
	ctx, cancel := context.WithTimeout(c.Context(), 5*time.Second)
	defer cancel()
	tx, err := h.app.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// Serialize against demotion, then acquire the same account lock as publish.
	var allowed bool
	err = tx.QueryRowContext(ctx, `SELECT m.role IN ('owner','admin') FROM workspaces w
 JOIN organization_members m ON m.organization_id=w.organization_id
 WHERE w.id=$1 AND w.deleted_at IS NULL AND m.user_id=$2 FOR SHARE OF m,w`, ws, user).Scan(&allowed)
	if errors.Is(err, sql.ErrNoRows) || err == nil && !allowed {
		return apperr.ErrForbidden
	}
	if err != nil {
		return err
	}
	var paused bool
	err = tx.QueryRowContext(ctx, "SELECT a.category_paused "+categorySources+" AND a.workspace_id=$1 AND a.id=$2 FOR UPDATE OF a", ws, cmd.AccountID).Scan(&paused)
	if errors.Is(err, sql.ErrNoRows) {
		return apperr.ErrNotFound
	}
	if err != nil {
		return err
	}
	if paused && cmd.Action != "resume" && cmd.Action != "pause" {
		return apperr.New(apperr.KindConflict, "Resume indexing first")
	}
	if _, err = tx.ExecContext(ctx, `UPDATE storage_accounts SET category_paused=$2,category_control=category_control+1 WHERE id=$1`, cmd.AccountID, cmd.Action == "pause"); err != nil {
		return err
	}
	if cmd.Action != "pause" {
		// Keep quota deadlines, including across a rebuild. Missing streams will
		// naturally start from scratch. Existing files remain until a full sweep.
		for _, table := range []string{"category_scans", "category_drive_scans"} {
			_, err = tx.ExecContext(ctx, "UPDATE "+table+` SET requested=true,
 next_at=CASE WHEN failure='quota' THEN next_at ELSE now() END,
 checkpoint=CASE WHEN $2 THEN NULL ELSE checkpoint END,
 page_token=CASE WHEN $2 THEN '' ELSE page_token END,
 indexed=indexed AND NOT $2,
 failure=CASE WHEN failure='denied' OR (failure='quota' AND next_at>now()) THEN failure ELSE '' END
 WHERE account_id=$1`, cmd.AccountID, cmd.Action == "reindex")
			if err != nil {
				return err
			}
		}
	}
	if err = recordCategoryEvent(ctx, tx, ws, cmd.AccountID, cmd.Action, ""); err != nil {
		return err
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	return c.JSON(cmd)
}

// Called under the account lock. Suppress unchanged terminal states (e.g.
// minute-by-minute delta checks), but always record explicit user commands.
func recordCategoryEvent(ctx context.Context, tx *sql.Tx, ws, id uuid.UUID, action, reason string) error {
	if action == "" {
		err := tx.QueryRowContext(ctx, `SELECT status,reason FROM category_monitor WHERE account_id=$1 AND status<>'indexing'
 AND (status,reason) IS DISTINCT FROM (SELECT ROW(action,reason) FROM category_history WHERE account_id=$1 AND workspace_id=$2 ORDER BY id DESC LIMIT 1)`, id, ws).Scan(&action, &reason)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO category_history(workspace_id,account_id,action,reason) VALUES($1,$2,$3,$4)`, ws, id, action, reason)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `DELETE FROM category_history WHERE account_id=$1 AND id <=
 (SELECT id FROM category_history WHERE account_id=$1 ORDER BY id DESC OFFSET 200 LIMIT 1)`, id)
	return err
}

func (h *s3GatewayHandler) DriveCategoryHistory(c fiber.Ctx) error {
	ws, err := h.driveWorkspace(c)
	if err != nil {
		return err
	}
	user, _ := currentUser(c)
	page, err := strconv.ParseInt(c.Query("page", "1"), 10, 32)
	if err != nil || page < 1 {
		return apperr.New(apperr.KindBadRequest, "Invalid page")
	}
	var account *uuid.UUID
	if raw := c.Query("account_id"); raw != "" {
		id, err := uuid.Parse(raw)
		if err != nil {
			return apperr.New(apperr.KindBadRequest, "Invalid account")
		}
		account = &id
	}
	ctx, cancel := context.WithTimeout(c.Context(), 5*time.Second)
	defer cancel()
	var data json.RawMessage
	var total int
	err = h.app.DB.QueryRowContext(ctx, `WITH events AS (
 SELECT e.id,e.account_id,e.action,e.created_at,e.reason FROM category_history e
 JOIN storage_accounts a ON a.id=e.account_id AND a.workspace_id=e.workspace_id
 WHERE e.workspace_id=$1 AND ($2::uuid IS NULL OR e.account_id=$2)
 )
 SELECT (SELECT count(*) FROM events),coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
 'account_id',account_id,'action',action,'created_at',created_at,'reason',nullif(reason,''))) ORDER BY id DESC)
 FROM (SELECT * FROM events ORDER BY id DESC LIMIT 20 OFFSET $3) page),'[]'::jsonb)
 FROM workspaces w JOIN organization_members m ON m.organization_id=w.organization_id
 WHERE w.id=$1 AND w.deleted_at IS NULL AND m.user_id=$4`, ws, account, (page-1)*20, user).Scan(&total, &data)
	if errors.Is(err, sql.ErrNoRows) {
		return apperr.ErrForbidden
	}
	if err != nil {
		return err
	}
	return c.JSON(fiber.Map{"data": data, "metadata": fiber.Map{"total": total}})
}
