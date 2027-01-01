package handlers

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"
	"unicode/utf8"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const poolAutoMaxVerify = 25

type poolAutoResult struct {
	Empty   []poolDisabledView `json:"empty,omitempty"`
	Created int                `json:"created"`
	Partial bool               `json:"partial"`
	Skipped int                `json:"skipped"`
}

type poolDisabledView struct {
	FolderID string `json:"folder_id"`
	Name     string `json:"name"`
}

// lockPoolFolder serializes create, delete, and auto-create operations for the
// same (workspace_id, folder_id) pair within the enclosing transaction.
func lockPoolFolder(ctx context.Context, tx *sql.Tx, ws uuid.UUID, folderID string) error {
	_, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('pool:' || $1::text || ':' || $2, 0))`, ws, folderID)
	return err
}

func poolAutoName(raw string) string {
	name := strings.TrimSpace(strings.ReplaceAll(raw, "\x00", ""))
	if name == "" {
		return "Shared folder"
	}
	if utf8.RuneCountInString(name) > 255 {
		runes := []rune(name)
		name = strings.TrimSpace(string(runes[:255]))
		if name == "" {
			return "Shared folder"
		}
	}
	return name
}

func loadDisabledFolders(ctx context.Context, q poolExec, ws uuid.UUID) (map[string]bool, error) {
	rows, err := q.QueryContext(ctx, `SELECT folder_id FROM storage_pool_disabled WHERE workspace_id=$1`, ws)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	disabled := map[string]bool{}
	for rows.Next() {
		var folderID string
		if err := rows.Scan(&folderID); err != nil {
			return nil, err
		}
		disabled[folderID] = true
	}
	return disabled, rows.Err()
}

// Disabled lists pools explicitly disabled (deleted) in this workspace so an
// admin can re-enable one through the manual Create dialog.
func (h *poolHandler) Disabled(c fiber.Ctx) error {
	ws, user, err := h.scope(c)
	if err != nil {
		return err
	}
	out := []poolDisabledView{}
	err = h.tx(c.Context(), ws, user, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(c.Context(), `SELECT folder_id,name FROM storage_pool_disabled
 WHERE workspace_id=$1 ORDER BY lower(name),name,folder_id`, ws)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item poolDisabledView
			if err := rows.Scan(&item.FolderID, &item.Name); err != nil {
				return err
			}
			out = append(out, item)
		}
		return rows.Err()
	})
	if err != nil {
		return err
	}
	return dtos.OK(c, out)
}

func isTransientPoolError(err error) bool {
	switch poolErrorStatus(err) {
	case "quota", "timeout", "unavailable":
		return true
	}
	return false
}

// Auto verifies observed accounts and only adds empty folders selected by ID.
func (h *poolHandler) Auto(c fiber.Ctx) error {
	ws, user, err := h.scope(c)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolTimeout)
	defer cancel()

	var body struct {
		Include []string `json:"include_empty"`
	}
	if len(c.Body()) > 0 && (len(c.Body()) > 16384 || c.Bind().Body(&body) != nil || len(body.Include) > poolAutoMaxVerify) {
		return apperr.New(apperr.KindBadRequest, "Invalid folder selection")
	}
	disc, err := h.discoverPoolCandidates(c.Context(), ctx, ws, user, true)
	if err != nil {
		return err
	}
	if len(disc.all) < 2 {
		return dtos.OK(c, poolAutoResult{})
	}

	result := poolAutoResult{
		Partial: disc.partial,
	}

	active := make([]poolSuggestionCandidate, 0, len(disc.candidates))
	for _, cand := range disc.candidates {
		if disc.disabled[cand.suggestion.FolderID] {
			result.Skipped++
			continue
		}
		active = append(active, cand)
	}
	if len(active) > poolAutoMaxVerify {
		active = active[:poolAutoMaxVerify]
		result.Partial = true
	}

	for _, cand := range active {
		if err := c.Context().Err(); err != nil {
			return err
		}
		if ctx.Err() != nil {
			result.Partial = true
			break
		}
		folderID := cand.suggestion.FolderID
		if folderID == "root" || !poolFolderID.MatchString(folderID) {
			result.Skipped++
			result.Partial = true
			continue
		}
		if cand.partial {
			result.Partial = true
		}

		accounts := cand.accounts
		if len(accounts) < 2 {
			result.Skipped++
			continue
		}

		checks := h.inspect(ctx, accounts, folderID)
		if err := c.Context().Err(); err != nil {
			return err
		}

		created, partial, err := h.tryAutoCreatePool(ctx, ws, user, folderID, cand.suggestion.Name, checks, body.Include, &result)
		if partial {
			result.Partial = true
		}
		if err != nil {
			if errors.Is(err, apperr.ErrForbidden) {
				return err
			}
			if errors.Is(err, errPoolChanged) {
				result.Skipped++
				result.Partial = true
				continue
			}
			return err
		}
		if created {
			result.Created++
		} else {
			result.Skipped++
		}
	}

	return dtos.OK(c, result)
}

func (h *poolHandler) tryAutoCreatePool(ctx context.Context, ws, user uuid.UUID, folderID, fallbackName string, checks []poolCheck, include []string, result *poolAutoResult) (created, partial bool, err error) {
	ownerIdx := -1
	for i, check := range checks {
		if check.err != nil {
			if isTransientPoolError(check.err) {
				partial = true
			}
			continue
		}
		if ownerIdx < 0 && check.canOwn() && check.folder.Account.PermissionID != "" {
			ownerIdx = i
		}
	}
	// Never create a permanent subset pool when any observed account failed transiently.
	if partial || ownerIdx < 0 {
		return false, partial, nil
	}

	owner := checks[ownerIdx]
	ownerPerm := owner.folder.Account.PermissionID
	seenPerms := map[string]bool{ownerPerm: true}
	selected := []poolCheck{owner}
	selectedAccounts := []poolAccount{owner.account}

	for i, check := range checks {
		if i == ownerIdx {
			continue
		}
		if check.err != nil || !check.canJoin(ownerPerm) {
			continue
		}
		perm := check.folder.Account.PermissionID
		if perm == "" || seenPerms[perm] {
			continue
		}
		if len(selected) >= poolMaxMembers {
			partial = true
			break
		}
		seenPerms[perm] = true
		selected = append(selected, check)
		selectedAccounts = append(selectedAccounts, check.account)
	}
	if len(selected) < 2 {
		return false, partial, nil
	}

	// Deterministic lock order avoids deadlocks across concurrent requests.
	slices.SortFunc(selectedAccounts, func(a, b poolAccount) int {
		return slices.Compare(a.ID[:], b.ID[:])
	})

	name := poolAutoName(owner.folder.Name)
	if strings.TrimSpace(owner.folder.Name) == "" {
		name = poolAutoName(fallbackName)
	}

	probe, ok := owner.source.(interface {
		CleanupEmpty(context.Context, string) (bool, error)
	})
	if !ok {
		return false, true, nil
	}
	empty, err := probe.CleanupEmpty(ctx, folderID)
	if err != nil {
		return false, true, nil
	}
	if empty && !slices.Contains(include, folderID) {
		result.Empty = append(result.Empty, poolDisabledView{FolderID: folderID, Name: name})
		return false, partial, nil
	}
	err = h.tx(ctx, ws, user, func(tx *sql.Tx) error {
		if err := lockPoolFolder(ctx, tx, ws, folderID); err != nil {
			return err
		}
		var blocked bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM storage_pools WHERE workspace_id=$1 AND folder_id=$2)
 OR EXISTS(SELECT 1 FROM storage_pool_disabled WHERE workspace_id=$1 AND folder_id=$2)`, ws, folderID).Scan(&blocked); err != nil {
			return err
		}
		if blocked {
			return nil
		}
		if err := lockAccounts(ctx, tx, ws, selectedAccounts); err != nil {
			return err
		}
		var id uuid.UUID
		err := tx.QueryRowContext(ctx, `INSERT INTO storage_pools(workspace_id,name,folder_id,folder_name,folder_owner_name,folder_owner_email)
 VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`,
			ws, name, folderID, owner.folder.Name, owner.folder.Owner.Name, owner.folder.Owner.Email).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if err := recordPoolEvent(ctx, tx, poolEvent{Workspace: ws, Pool: id, Actor: user, Action: "created"}); err != nil {
			return err
		}
		for i, check := range selected {
			role := "member"
			if i == 0 {
				role = "owner"
			}
			if err := insertPoolMember(ctx, tx, ws, user, id, check, role); err != nil {
				return err
			}
		}
		created = true
		return nil
	})
	if err != nil {
		return false, partial, err
	}
	return created, partial, nil
}
