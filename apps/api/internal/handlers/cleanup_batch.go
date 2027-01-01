package handlers

import (
	"context"
	"database/sql"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type emptyStep struct {
	emptyRequest
	parent string
	name   string
}

type emptyResult struct {
	cleanupResult
	Name string `json:"name"`
}

// Plan all selected roots together. Maximum depth puts an overlapping
// selection after its children, and each folder is processed only once.
func (h *s3GatewayHandler) emptyBatch(c fiber.Ctx, o cleanupOwner, action string, items []emptyRequest) error {
	if len(items) == 0 || len(items) > cleanupBatch {
		return apperr.New(apperr.KindBadRequest, "Choose 1 to %d folders", cleanupBatch)
	}
	selected := map[cleanupRef]emptyRequest{}
	var ids, accounts []string
	for _, r := range items {
		if r.AccountID == uuid.Nil || !poolFolderID.MatchString(r.FileID) || r.FileID == "root" || r.Version == "" || selected[r.cleanupRef].Version != "" {
			return apperr.New(apperr.KindBadRequest, "Invalid or repeated folder")
		}
		selected[r.cleanupRef] = r
		ids = append(ids, r.FileID)
		accounts = append(accounts, r.AccountID.String())
	}
	ctx, cancel := context.WithTimeout(c.Context(), cleanupActionTimeout)
	defer cancel()
	var steps []emptyStep
	err := h.cleanupRead(ctx, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, `WITH RECURSIVE roots AS (
 SELECT r.account_id,r.file_id FROM unnest($2::uuid[],$3::text[]) r(account_id,file_id)
 JOIN storage_accounts a ON a.id=r.account_id JOIN providers p ON p.id=a.provider_id
 WHERE a.workspace_id=$1 AND p.slug='google_drive' AND `+activeCategoryAccount+`
 )`+emptyTrees+`, plan AS (
 SELECT t.account_id,t.file_id,max(t.depth) AS depth FROM tree t
 JOIN empties e ON e.account_id=t.account_id AND e.file_id=t.top GROUP BY t.account_id,t.file_id
 )
 SELECT i.account_id,i.file_id,i.parent_id,i.version,i.name,e.descendants
 FROM plan JOIN cleanup_items i USING(account_id,file_id) LEFT JOIN empties e USING(account_id,file_id)
 ORDER BY plan.depth DESC,i.account_id,i.file_id`, o.ws, accounts, ids)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var step emptyStep
			var count *int64
			if err := rows.Scan(&step.AccountID, &step.FileID, &step.parent, &step.Version, &step.name, &count); err != nil {
				return err
			}
			if !poolFolderID.MatchString(step.FileID) || step.FileID == "root" {
				return apperr.New(apperr.KindConflict, "Folders changed. Refresh and review again.")
			}
			if r, ok := selected[step.cleanupRef]; ok {
				if count == nil || r.Descendants != *count || step.Version != r.Version {
					return apperr.New(apperr.KindConflict, "Folders changed. Refresh and review again.")
				}
				// Only explicitly reviewed pools may be disabled.
				step.PoolID = r.PoolID
				delete(selected, step.cleanupRef)
			}
			step.Action = action
			steps = append(steps, step)
		}
		return rows.Err()
	})
	if err != nil {
		return err
	}
	if len(selected) > 0 {
		return apperr.New(apperr.KindConflict, "Folders changed or the scan is incomplete. Refresh and review again.")
	}
	failed := map[cleanupRef]bool{}
	results := make([]emptyResult, 0, len(steps))
	for _, step := range steps {
		result := emptyResult{cleanupResult: cleanupResult{cleanupRef: step.cleanupRef}, Name: step.name}
		if failed[step.cleanupRef] {
			result.Code, result.Error = "child_failed", "Skipped because a subfolder could not be changed."
		} else if ctx.Err() != nil {
			result.Code, result.Error = "not_sent", "Time limit reached. This folder was not processed."
		} else if err := h.changeEmpty(ctx, o, step.emptyRequest); err != nil {
			result.Code = "unverified"
			_, result.Error = apperr.From(err)
		} else {
			result.OK = true
		}
		if !result.OK {
			failed[cleanupRef{step.AccountID, step.parent}] = true
		}
		results = append(results, result)
	}
	return dtos.OK(c, results)
}
