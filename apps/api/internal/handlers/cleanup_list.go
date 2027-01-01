package handlers

import (
	"cmp"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"sync"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const cleanupLiveLimit = 25

func (h *s3GatewayHandler) cleanupItems(c fiber.Ctx) error {
	o, err := h.cleanupAccess(c)
	if err != nil {
		return err
	}
	category := c.Query("category")
	if _, ok := cleanupCategories[category]; !ok {
		return apperr.New(apperr.KindBadRequest, "Invalid category")
	}
	live := category == "shortcut" || category == "empty"
	limit := int64(100)
	if live {
		limit = cleanupLiveLimit
	}
	f, err := cleanupQuery(c, cleanupLarge, limit)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(c.Context(), cleanupQueryTimeout)
	defer cancel()
	var items []cleanupItem
	partial := false
	err = h.cleanupRead(ctx, func(tx *sql.Tx) error {
		scans, err := cleanupScans(ctx, tx, o.ws)
		if err != nil {
			return err
		}
		partial = !cleanupComplete(scans, f.account)
		items, err = cleanupList(ctx, tx, o.ws, category, f)
		return err
	})
	if err != nil {
		return err
	}
	slices.SortFunc(items, func(a, b cleanupItem) int {
		return cmp.Or(cmp.Compare(b.rank, a.rank), slices.Compare(a.AccountID[:], b.AccountID[:]), strings.Compare(a.key, b.key))
	})
	next := ""
	if len(items) > f.limit {
		items = items[:f.limit]
		last := items[f.limit-1]
		next = cleanupCursor{Rank: last.rank, Account: last.AccountID, Key: last.key}.encode()
	}
	if live {
		var unknown bool
		items, unknown = h.cleanupVerify(ctx, o.ws, items)
		partial = partial || unknown
	}
	return dtos.List(c, items, dtos.Metadata{"next_cursor": next, "partial": partial})
}

// cleanupVerify keeps the candidates Google confirms. The stored scan cannot
// see other owners' files in a folder, nor targets in other drives.
func (h *s3GatewayHandler) cleanupVerify(ctx context.Context, ws uuid.UUID, items []cleanupItem) ([]cleanupItem, bool) {
	sources := map[uuid.UUID]connectors.CleanupSource{}
	for _, i := range items {
		if _, ok := sources[i.AccountID]; !ok {
			src, err := h.cleanupSource(ctx, ws, i.AccountID)
			if err != nil {
				src = nil
			}
			sources[i.AccountID] = src
		}
	}
	keep := make([]bool, len(items))
	unknown := make([]bool, len(items))
	var wg sync.WaitGroup
	slots := make(chan struct{}, 6)
	for n := range items {
		i := &items[n]
		src := sources[i.AccountID]
		if src == nil {
			unknown[n] = true
			continue
		}
		slots <- struct{}{}
		wg.Go(func() {
			defer func() { <-slots }()
			var err error
			if i.Kind == "folder" {
				var folder connectors.FolderContents
				nested := i.EmptyDescendants != nil && *i.EmptyDescendants > 0
				folder, err = src.CleanupContents(ctx, i.FileID, !nested)
				keep[n] = folder.Files == 0 && (folder.Folders > 0) == nested && int64(folder.Folders) <= i.rank && folder.Version == i.Version
				i.Actions = []string{"hide"}
				if folder.CanTrash && !i.poolBlocked {
					i.Actions = append(i.Actions, "trash")
				}
			} else {
				i.Reason, err = src.CleanupBroken(ctx, i.FileID)
				keep[n] = i.Reason != ""
			}
			// A row that is gone from Google is stale, not unknown.
			if err != nil {
				keep[n], unknown[n] = false, !errors.Is(err, connectors.ErrMissing)
			}
		})
	}
	wg.Wait()
	out := []cleanupItem{}
	for n, i := range items {
		if keep[n] {
			out = append(out, i)
		}
	}
	return out, slices.Contains(unknown, true)
}

type cleanupRef struct {
	AccountID uuid.UUID `json:"account_id"`
	FileID    string    `json:"file_id"`
}

type cleanupGroup struct {
	MD5        string        `json:"md5"`
	Size       int64         `json:"size"`
	Count      int64         `json:"count"`
	Accounts   int64         `json:"accounts"`
	Reclaim    int64         `json:"reclaimable_bytes"`
	Keep       cleanupRef    `json:"suggested_keep"`
	KeepReason string        `json:"keep_reason"`
	Items      []cleanupItem `json:"items"`
	sha        string
}

func (h *s3GatewayHandler) cleanupDuplicates(c fiber.Ctx) error {
	o, err := h.cleanupAccess(c)
	if err != nil {
		return err
	}
	f, err := cleanupQuery(c, 1, 50)
	if err != nil {
		return err
	}
	f.minSize = max(f.minSize, 1)
	ctx, cancel := context.WithTimeout(c.Context(), cleanupQueryTimeout)
	defer cancel()
	groups := []cleanupGroup{}
	partial, next := false, ""
	err = h.cleanupRead(ctx, func(tx *sql.Tx) error {
		scans, err := cleanupScans(ctx, tx, o.ws)
		if err != nil {
			return err
		}
		partial = !cleanupComplete(scans, f.account)
		rows, err := tx.QueryContext(ctx, cleanupOwned+cleanupGroups+` SELECT md5,sha256,size_bytes,n,accounts,reclaim,keep_id,keep_account,keep_reason FROM groups
 WHERE NOT $4::bool OR reclaim<$5::bigint OR reclaim=$5 AND md5||'/'||sha256||'/'||size_bytes>$6::text COLLATE "C"
 ORDER BY reclaim DESC,(md5||'/'||sha256||'/'||size_bytes) COLLATE "C" LIMIT $7`, o.ws, f.account, f.minSize, f.cursor.Set, f.cursor.Rank, f.cursor.Key, f.limit+1)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var g cleanupGroup
			if err := rows.Scan(&g.MD5, &g.sha, &g.Size, &g.Count, &g.Accounts, &g.Reclaim, &g.Keep.FileID, &g.Keep.AccountID, &g.KeepReason); err != nil {
				return err
			}
			groups = append(groups, g)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		rows.Close()
		if len(groups) > f.limit {
			groups = groups[:f.limit]
			last := groups[f.limit-1]
			next = cleanupCursor{Rank: last.Reclaim, Key: last.MD5 + "/" + last.sha + "/" + jsonInt(last.Size)}.encode()
		}
		for i := range groups {
			g := &groups[i]
			// The suggested copy sorts first, so the cap never hides it.
			rows, err := tx.QueryContext(ctx, cleanupOwned+`, page AS (SELECT owned.*,CASE WHEN file_id=$6 THEN 1 ELSE 0 END AS rank FROM owned
 WHERE md5=$3 AND sha256=$4 AND size_bytes=$5 AND md5<>'' AND NOT trashed ORDER BY rank DESC,account_id,file_id LIMIT 100)`+cleanupRows, o.ws, f.account, g.MD5, g.sha, g.Size, g.Keep.FileID)
			if err != nil {
				return err
			}
			if g.Items, err = scanCleanupItems(rows); err != nil {
				return err
			}
		}
		return cleanupCopies(ctx, tx, o.ws, f.account, groups)
	})
	if err != nil {
		return err
	}
	return dtos.List(c, groups, dtos.Metadata{"next_cursor": next, "partial": partial})
}

func jsonInt(n int64) string { raw, _ := json.Marshal(n); return string(raw) }

type cleanupFolder struct {
	FileID  string  `json:"file_id"`
	Key     *string `json:"key"`
	Name    string  `json:"name"`
	Files   int64   `json:"files"`
	Folders int64   `json:"folders"`
	Size    int64   `json:"size"`
}

func (h *s3GatewayHandler) cleanupFolders(c fiber.Ctx) error {
	o, err := h.cleanupAccess(c)
	if err != nil {
		return err
	}
	f, err := cleanupQuery(c, 0, 100)
	if err != nil {
		return err
	}
	parent := c.Query("parent")
	if !f.account.Valid || len(parent) > 4096 {
		return apperr.New(apperr.KindBadRequest, "Choose an account and a valid folder")
	}
	ctx, cancel := context.WithTimeout(c.Context(), cleanupQueryTimeout)
	defer cancel()
	folders := []cleanupFolder{}
	partial := false
	var direct struct {
		Files int64 `json:"files"`
		Size  int64 `json:"size"`
	}
	err = h.cleanupRead(ctx, func(tx *sql.Tx) error {
		scans, err := cleanupScans(ctx, tx, o.ws)
		if err != nil {
			return err
		}
		at := slices.IndexFunc(scans, func(s cleanupScanView) bool { return s.AccountID == f.account.UUID })
		if at < 0 {
			return apperr.ErrNotFound
		}
		partial = !cleanupComplete(scans, f.account)
		if scans[at].State == "never" {
			return nil
		}
		query, args := cleanupUsage, []any{f.account.UUID, parent}
		if scans[at].ProviderSlug != "google_drive" {
			if parent != "" {
				parent = strings.Trim(parent, "/") + "/"
			}
			query, args = cleanupLocalUsage, []any{f.account.UUID, parent}
		}
		rows, err := tx.QueryContext(ctx, query, args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var d cleanupFolder
			var here bool
			if err := rows.Scan(&here, &d.FileID, &d.Key, &d.Name, &d.Files, &d.Folders, &d.Size); err != nil {
				return err
			}
			if here {
				direct.Files, direct.Size = d.Files, d.Size
			} else {
				folders = append(folders, d)
			}
		}
		return rows.Err()
	})
	if err != nil {
		return err
	}
	return dtos.List(c, folders, dtos.Metadata{"next_cursor": "", "partial": partial, "direct": direct})
}

// UNION drops repeated folders, so a cycle in stale rows cannot loop.
var cleanupUsage = `WITH RECURSIVE own AS NOT MATERIALIZED (
 SELECT i.*,i.mime_type='` + cleanupFolderMime + `' AS folder FROM cleanup_items i WHERE i.account_id=$1 AND i.scoped AND NOT i.trashed AND` + notVirtualBlob("i.name") + `
), at AS (
 SELECT COALESCE(NULLIF($2::text,''),s.root_id) AS id,s.root_id FROM cleanup_scans s JOIN storage_accounts a ON a.id=s.account_id AND a.category_epoch=s.epoch WHERE s.account_id=$1
), tree(top,id) AS (
 SELECT o.file_id,o.file_id FROM own o JOIN at ON o.parent_id=at.id WHERE o.folder
 UNION SELECT t.top,o.file_id FROM tree t JOIN own o ON o.parent_id=t.id WHERE o.folder
), usage AS (
 SELECT t.top,count(o.file_id) FILTER (WHERE NOT o.folder) AS files,count(o.file_id) FILTER (WHERE o.folder) AS folders,COALESCE(sum(o.quota_bytes),0)::bigint AS size
 FROM tree t LEFT JOIN own o ON o.parent_id=t.id GROUP BY t.top
), above(parent,path,depth) AS (
 SELECT at.id,'',0 FROM at
 UNION ALL SELECT o.parent_id,o.name||'/'||a.path,depth+1 FROM above a JOIN own o ON o.file_id=a.parent CROSS JOIN at
 WHERE depth<100 AND a.parent<>at.root_id AND strpos(o.name,'/')=0
), base AS (SELECT path FROM above JOIN at ON above.parent=at.root_id LIMIT 1)
(SELECT false,u.top,CASE WHEN strpos(o.name,'/')=0 THEN (SELECT path FROM base)||o.name END,o.name,u.files,u.folders,u.size FROM usage u JOIN own o ON o.file_id=u.top ORDER BY u.size DESC,o.name,u.top LIMIT 200)
UNION ALL SELECT true,'',NULL,'',count(o.file_id),0,COALESCE(sum(o.quota_bytes),0)::bigint FROM own o JOIN at ON o.parent_id=at.id WHERE NOT o.folder`

// Other providers store full paths, and folders exist only as prefixes.
var cleanupLocalUsage = `WITH files AS (
 SELECT substr(COALESCE(entry->>'prefix',''),length($2::text)+1) AS rest,(entry->>'size')::bigint AS size FROM category_local_files
 WHERE account_id=$1 AND starts_with(COALESCE(entry->>'prefix',''),$2) AND` + notVirtualBlob("concat(entry->>'prefix',entry->>'name')") + `
), usage AS (
 SELECT split_part(rest,'/',1) AS name,count(*) AS files,count(DISTINCT rest) FILTER (WHERE strpos(rest,'/')<length(rest)) AS folders,COALESCE(sum(size),0)::bigint AS size FROM files GROUP BY 1
)
(SELECT false,'',$2||name,name,files,folders,size FROM usage WHERE name<>'' ORDER BY size DESC,name LIMIT 200)
UNION ALL SELECT true,'',NULL,'',files,0,size FROM usage WHERE name=''`
