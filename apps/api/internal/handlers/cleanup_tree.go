package handlers

import (
	"context"
	"time"

	"github.com/google/uuid"
)

// Each item has one parent, so any reachable cycle must revisit its root.
// Reject truncated paths and unscoped rows instead of treating them as leaves.
const emptyTrees = `, tree(account_id,top,file_id,depth,generation) AS (
 SELECT i.account_id,i.file_id,i.file_id,0,s.generation FROM roots r
 JOIN cleanup_items i USING(account_id,file_id)
 JOIN cleanup_scans s USING(account_id)
 JOIN storage_accounts a ON a.id=s.account_id AND a.category_epoch=s.epoch
 WHERE NOT s.running AND NOT s.partial AND s.failure='' AND s.finished_at IS NOT NULL
 AND i.generation=s.generation AND i.scoped AND NOT i.trashed AND i.mime_type='` + cleanupFolderMime + `'
 UNION ALL
 SELECT t.account_id,t.top,c.file_id,t.depth+1,t.generation FROM tree t
 JOIN cleanup_items c ON c.account_id=t.account_id AND c.parent_id=t.file_id
 WHERE NOT c.trashed AND c.mime_type='` + cleanupFolderMime + `' AND t.depth<100 AND (t.depth=0 OR t.file_id<>t.top)
), empties AS (
 SELECT t.account_id,t.top AS file_id,count(*)-1 AS descendants FROM tree t
 GROUP BY t.account_id,t.top
 HAVING bool_and(t.depth<100 AND (t.depth=0 OR t.file_id<>t.top) AND NOT EXISTS(
 SELECT FROM cleanup_items c WHERE c.account_id=t.account_id AND c.parent_id=t.file_id AND NOT c.trashed
 AND (NOT c.scoped OR c.generation<>t.generation OR c.mime_type<>'` + cleanupFolderMime + `')))
)`

func cleanupCandidates(category string) string {
	if category != "empty" {
		return cleanupOwned
	}
	return cleanupOwned + `, roots AS (SELECT account_id,file_id FROM owned WHERE NOT trashed AND mime_type='` + cleanupFolderMime + `')` + emptyTrees
}

func (h *s3GatewayHandler) markEmpty(ctx context.Context, ws uuid.UUID, entries []DriveEntry) {
	var accounts, ids []string
	byFolder := map[cleanupRef][]int{}
	for n, e := range entries {
		if e.Type == "folder" && e.ProviderSlug == "google_drive" && e.ID != "" && !e.Shortcut {
			id, err := uuid.Parse(e.AccountID)
			if err != nil {
				continue
			}
			ref := cleanupRef{id, e.ID}
			byFolder[ref] = append(byFolder[ref], n)
			accounts = append(accounts, e.AccountID)
			ids = append(ids, e.ID)
		}
	}
	if len(ids) == 0 {
		return
	}
	ctx, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	rows, err := h.app.DB.QueryContext(ctx, `WITH RECURSIVE roots AS (
 SELECT DISTINCT r.account_id,r.file_id FROM unnest($1::uuid[],$2::text[]) r(account_id,file_id)
 JOIN storage_accounts a ON a.id=r.account_id WHERE a.workspace_id=$3
 )`+emptyTrees+` SELECT account_id,file_id FROM empties`, accounts, ids, ws)
	if err != nil {
		return
	}
	defer rows.Close()

	for rows.Next() {
		var r cleanupRef
		if rows.Scan(&r.AccountID, &r.FileID) != nil {
			return
		}
		for _, n := range byFolder[r] {
			entries[n].EmptySubtree = true
		}
	}
}

func cleanupJoin(category string) string {
	if category == "empty" {
		return " JOIN empties USING(account_id,file_id)"
	}
	return ""
}
