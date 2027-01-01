package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"slices"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

const cleanupLarge = 100 << 20

const cleanupFolderMime = "application/vnd.google-apps.folder"
const cleanupShortcutMime = "application/vnd.google-apps.shortcut"

// owned holds each Google file once, even when two connected accounts are the
// same Google user. $1 is the workspace, $2 an optional account.
var cleanupOwned = `WITH RECURSIVE scope AS MATERIALIZED (
 SELECT a.id,COALESCE(NULLIF(a.account_email,''),a.display_name) AS label,p.slug,s.root_id,s.account_id IS NOT NULL AS scanned
 FROM storage_accounts a JOIN providers p ON p.id=a.provider_id
 LEFT JOIN cleanup_scans s ON s.account_id=a.id AND s.epoch=a.category_epoch AND p.slug='google_drive'
 WHERE a.workspace_id=$1 AND ` + activeCategoryAccount + ` AND ($2::uuid IS NULL OR a.id=$2)
), owned AS NOT MATERIALIZED (
 SELECT i.*,s.root_id,s.label,s.slug FROM cleanup_items i JOIN scope s ON s.id=i.account_id AND s.scanned
 WHERE i.scoped AND` + notVirtualBlob("i.name") + `AND NOT EXISTS(SELECT FROM cleanup_items d JOIN scope o ON o.id=d.account_id AND o.scanned
  WHERE d.file_id=i.file_id AND d.scoped AND d.account_id<i.account_id)
)`

// Fixed SQL per category. $3 is the smallest size, $4 the newest age. The
// local column is the matching test on the index of other providers.
var cleanupCategories = map[string]struct{ where, local, rank string }{
	"large":    {"NOT trashed AND mime_type<>'" + cleanupFolderMime + "' AND quota_bytes>=greatest($3,1)", "size>=greatest($3,1)", "quota_bytes"},
	"old":      {"NOT trashed AND mime_type NOT IN ('" + cleanupFolderMime + "','" + cleanupShortcutMime + "') AND modified_at<$4", "modified_at<$4 AND modified_at>'1971-01-01'", "-(extract(epoch FROM modified_at)*1000000)::bigint"},
	"orphaned": {"NOT trashed AND parent_id=''", "", "quota_bytes"},
	"trash":    {"trashed", "", "quota_bytes"},
	"shortcut": {`NOT trashed AND mime_type='` + cleanupShortcutMime + `' AND NOT EXISTS(SELECT FROM cleanup_items t WHERE t.account_id=owned.account_id AND t.file_id=owned.target_id AND NOT t.trashed)`, "", "quota_bytes"},
	"empty":    {`NOT EXISTS(SELECT FROM storage_pool_disabled d WHERE d.workspace_id=$1 AND d.folder_id=owned.file_id)`, "", "descendants"},
}

var cleanupLocal = `(SELECT f.account_id,f.object_key,f.entry,s.label,s.slug,(f.entry->>'size')::bigint AS size,(f.entry->>'last_modified')::timestamptz AS modified_at
 FROM category_local_files f JOIN scope s ON s.id=f.account_id WHERE` + notVirtualBlob("concat(f.entry->>'prefix',f.entry->>'name')") + `) l`

// The copy that stays is shared (links keep working), then has the most free space, then is
// outside Google, then is oldest. S3 has no quota or Trash, so its copies are never reclaimable.
var cleanupGroups = `, copies AS (
 SELECT account_id,file_id,md5,sha256,size_bytes,quota_bytes,shared,created_at,true AS google
 FROM owned WHERE NOT trashed AND md5<>'' AND size_bytes>=$3
), space AS (
 SELECT s.id,CASE WHEN s.slug<>'google_drive' OR c.kind='unlimited' THEN 9223372036854775807 WHEN u.total_bytes IS NOT NULL THEN greatest(u.total_bytes-u.used_bytes,0) END AS free
 FROM scope s LEFT JOIN storage_capacity_accounts c ON c.account_id=s.id
 LEFT JOIN LATERAL (SELECT total_bytes,used_bytes FROM storage_capacity_samples WHERE account_id=s.id ORDER BY day DESC LIMIT 1) u ON true
), placed AS (
 SELECT x.*,space.free,row_number() OVER (PARTITION BY md5,sha256,size_bytes ORDER BY shared DESC,free DESC NULLS LAST,google,created_at,file_id,account_id) AS place
 FROM (SELECT * FROM copies UNION ALL
  SELECT l.account_id,l.object_key,g.md5,g.sha256,g.size_bytes,0,false,l.modified_at,false
  FROM (SELECT DISTINCT md5,sha256,size_bytes FROM copies) g JOIN ` + cleanupLocal + ` ON l.entry->>'md5'=g.md5 AND l.size=g.size_bytes) x
 JOIN space ON space.id=x.account_id
), groups AS (
 SELECT md5,sha256,size_bytes,count(*) AS n,count(DISTINCT account_id) AS accounts,count(*) FILTER (WHERE google AND place>1) AS extra,
 COALESCE(sum(quota_bytes) FILTER (WHERE place>1),0)::bigint AS reclaim,
 min(file_id) FILTER (WHERE place=1) AS keep_id,min(account_id::text) FILTER (WHERE place=1)::uuid AS keep_account,
 CASE WHEN bool_or(shared) AND NOT bool_and(shared) THEN 'shared' WHEN bool_or(NOT google AND place=1) THEN 'no_quota'
  WHEN count(DISTINCT COALESCE(free,-1))>1 THEN 'free_space' ELSE 'oldest' END AS keep_reason
 FROM placed GROUP BY md5,sha256,size_bytes HAVING count(*)>1
)`

// cleanupCopies adds the S3 copies of one page of groups in a single read.
func cleanupCopies(ctx context.Context, tx *sql.Tx, ws uuid.UUID, account uuid.NullUUID, groups []cleanupGroup) error {
	md5s, sizes := make([]string, len(groups)), make([]int64, len(groups))
	for i, g := range groups {
		md5s[i], sizes[i] = g.MD5, g.Size
	}
	rows, err := tx.QueryContext(ctx, cleanupOwned+` SELECT account_id,object_key,entry,label,slug,0::bigint FROM (
 SELECT l.*,row_number() OVER (PARTITION BY l.entry->>'md5',l.size ORDER BY l.modified_at,l.object_key,l.account_id) AS n FROM `+cleanupLocal+`
 WHERE (l.entry->>'md5',l.size) IN (SELECT * FROM unnest($3::text[],$4::bigint[]))) r WHERE n<=100 ORDER BY n`, ws, account, md5s, sizes)
	if err != nil {
		return err
	}
	items, err := scanCleanupLocal(rows)
	if err != nil {
		return err
	}
	for n := range groups {
		g := &groups[n]
		for _, i := range items {
			if i.md5 != g.MD5 || *i.Size != g.Size {
				continue
			}
			// Objects have no ID, so the index key names them.
			if i.FileID = i.key; g.Keep == (cleanupRef{i.AccountID, i.FileID}) {
				g.Items = slices.Insert(g.Items, 0, i)
			} else {
				g.Items = append(g.Items, i)
			}
		}
	}
	return nil
}

type cleanupItem struct {
	EmptyDescendants *int64     `json:"empty_descendant_count,omitempty"`
	PoolID           *uuid.UUID `json:"pool_id,omitempty"`
	PoolName         string     `json:"pool_name,omitempty"`

	AccountID    uuid.UUID `json:"account_id"`
	AccountName  string    `json:"account_name"`
	ProviderSlug string    `json:"provider_slug"`
	FileID       string    `json:"file_id"`
	Name         string    `json:"name"`
	Kind         string    `json:"kind"`
	MimeType     string    `json:"mime_type"`
	Size         *int64    `json:"size"`
	Key          *string   `json:"key"`
	ModifiedAt   time.Time `json:"modified_at"`
	CreatedAt    time.Time `json:"created_at,omitzero"`
	Owned        *bool     `json:"owned_by_me"`
	Shared       *bool     `json:"shared"`
	Trashed      bool      `json:"trashed"`
	InPool       bool      `json:"in_pool"`
	PublicLink   bool      `json:"public_link"`
	Version      string    `json:"version"`
	Actions      []string  `json:"actions"`
	Reason       string    `json:"reason"`

	poolBlocked bool
	rank        int64
	key         string
	md5         string
}

// allow lists what the server would accept, before the live recheck.
func (i *cleanupItem) allow(explicit, poolRoot bool) {
	i.Actions = []string{}
	switch {
	case i.Trashed && !explicit:
		i.Reason = "inside_trashed_folder"
	case i.Trashed && i.Kind == "folder":
		i.Actions = []string{"restore"}
	case i.Trashed:
		i.Actions = []string{"restore", "delete"}
	case poolRoot:
		i.Reason = "in_pool"
	default:
		i.Actions = []string{"trash"}
	}
}

// Expects a relation "page" with the columns of owned plus rank. A path is
// only complete when every folder up to the root is owned and stored.
const cleanupRows = ` SELECT i.account_id,i.label,i.slug,i.file_id,i.name,i.mime_type,i.quota_bytes,i.modified_at,i.created_at,i.shared,i.trashed,i.explicitly_trashed,i.version,i.rank,
 EXISTS(SELECT FROM storage_pool_files f JOIN storage_pools sp ON sp.id=f.pool_id WHERE f.file_id=i.file_id AND sp.workspace_id=$1),
 pool.id,coalesce(pool.name,''),
 EXISTS(SELECT FROM storage_pools sp WHERE sp.folder_id=i.file_id AND sp.workspace_id<>$1)
 OR (pool.id IS NOT NULL AND NOT EXISTS(SELECT FROM storage_pool_members m WHERE m.pool_id=pool.id AND m.account_id=i.account_id AND m.role='owner' AND m.status='ok')),
 EXISTS(SELECT FROM public_links k WHERE k.workspace_id=$1 AND k.file_id=i.file_id AND k.revoked_at IS NULL AND k.expires_at>now()),
 (WITH RECURSIVE up(parent,path,depth) AS (SELECT i.parent_id,i.name,0
  UNION ALL SELECT d.parent_id,d.name||'/'||up.path,depth+1 FROM up JOIN cleanup_items d ON d.account_id=i.account_id AND d.file_id=up.parent
  WHERE depth<100 AND up.parent<>i.root_id AND strpos(d.name,'/')=0)
  SELECT path FROM up WHERE parent=i.root_id AND NOT i.trashed AND strpos(i.name,'/')=0 LIMIT 1)
 FROM page i LEFT JOIN storage_pools pool ON pool.workspace_id=$1 AND pool.folder_id=i.file_id ORDER BY i.rank DESC,i.account_id,i.file_id`

func scanCleanupItems(rows *sql.Rows) ([]cleanupItem, error) {
	defer rows.Close()
	items := []cleanupItem{}
	for rows.Next() {
		var i cleanupItem
		var size int64
		var shared, explicit bool
		owned := true
		if err := rows.Scan(&i.AccountID, &i.AccountName, &i.ProviderSlug, &i.FileID, &i.Name, &i.MimeType, &size, &i.ModifiedAt, &i.CreatedAt, &shared, &i.Trashed, &explicit, &i.Version, &i.rank, &i.InPool, &i.PoolID, &i.PoolName, &i.poolBlocked, &i.PublicLink, &i.Key); err != nil {
			return nil, err
		}
		i.Size, i.Shared, i.Owned, i.key, i.Kind = &size, &shared, &owned, i.FileID, "file"
		if i.MimeType == cleanupFolderMime {
			i.Kind = "folder"
		}
		i.allow(explicit, i.PoolID != nil || i.poolBlocked)
		items = append(items, i)
	}
	return items, rows.Err()
}

func cleanupList(ctx context.Context, tx *sql.Tx, ws uuid.UUID, category string, f cleanupFilter) ([]cleanupItem, error) {
	kind := cleanupCategories[category]
	at := f.cursor
	rows, err := tx.QueryContext(ctx, cleanupCandidates(category)+`, page AS (SELECT * FROM (SELECT owned.*,`+kind.rank+` AS rank FROM owned`+cleanupJoin(category)+` WHERE $3::bigint IS NOT NULL AND $4::timestamptz IS NOT NULL AND `+kind.where+`) r
 WHERE NOT $5::bool OR rank<$6::bigint OR rank=$6 AND (account_id,file_id)>($7::uuid,$8::text COLLATE "C") ORDER BY rank DESC,account_id,file_id LIMIT $9)`+cleanupRows,
		ws, f.account, f.minSize, f.before, at.Set, at.Rank, at.Account, at.Key, f.limit+1)
	if err != nil {
		return nil, err
	}
	items, err := scanCleanupItems(rows)
	if category == "empty" {
		for n := range items {
			items[n].EmptyDescendants = new(items[n].rank)
		}
	}
	if err != nil || kind.local == "" {
		return items, err
	}
	rank := "size"
	if category == "old" {
		rank = kind.rank
	}
	rows, err = tx.QueryContext(ctx, cleanupOwned+` SELECT account_id,object_key,entry,label,slug,rank FROM (
 SELECT l.*,`+rank+` AS rank FROM `+cleanupLocal+` WHERE $3::bigint IS NOT NULL AND $4::timestamptz IS NOT NULL AND `+kind.local+`) r
 WHERE NOT $5::bool OR rank<$6::bigint OR rank=$6 AND (account_id,object_key)>($7::uuid,$8::text COLLATE "C") ORDER BY rank DESC,account_id,object_key LIMIT $9`,
		ws, f.account, f.minSize, f.before, at.Set, at.Rank, at.Account, at.Key, f.limit+1)
	if err != nil {
		return nil, err
	}
	local, err := scanCleanupLocal(rows)
	return append(items, local...), err
}

func scanCleanupLocal(rows *sql.Rows) ([]cleanupItem, error) {
	defer rows.Close()
	var items []cleanupItem
	for rows.Next() {
		i := cleanupItem{Kind: "file", Actions: []string{}, Reason: "no_trash_support"}
		var raw []byte
		var e DriveEntry
		if err := rows.Scan(&i.AccountID, &i.key, &raw, &i.AccountName, &i.ProviderSlug, &i.rank); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(raw, &e); err != nil {
			return nil, err
		}
		path := e.Prefix + e.Name
		i.FileID, i.Name, i.MimeType, i.Size, i.ModifiedAt, i.Key, i.md5 = e.ID, e.Name, e.ContentType, &e.Size, e.LastModified, &path, e.MD5
		items = append(items, i)
	}
	return items, rows.Err()
}

func cleanupTotals(ctx context.Context, tx *sql.Tx, ws uuid.UUID, f cleanupFilter, add func(uuid.UUID, string, cleanupCount)) error {
	for name, kind := range cleanupCategories {
		query := cleanupCandidates(name) + ` SELECT account_id,count(*),coalesce(sum(quota_bytes),0) FROM owned` + cleanupJoin(name) + ` WHERE $3::bigint IS NOT NULL AND $4::timestamptz IS NOT NULL AND ` + kind.where + ` GROUP BY 1`
		if kind.local != "" {
			query += ` UNION ALL SELECT account_id,count(*),coalesce(sum(size),0) FROM ` + cleanupLocal + ` WHERE ` + kind.local + ` GROUP BY 1`
		}
		rows, err := tx.QueryContext(ctx, query, ws, f.account, f.minSize, f.before)
		if err != nil {
			return err
		}
		for rows.Next() {
			var id uuid.UUID
			var n cleanupCount
			if err := rows.Scan(&id, &n.Count, &n.Bytes); err != nil {
				rows.Close()
				return err
			}
			add(id, name, n)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
	}
	return nil
}

const upsertCleanupSQL = `INSERT INTO cleanup_items(account_id,file_id,generation,name,mime_type,size_bytes,quota_bytes,md5,sha256,parent_id,target_id,created_at,modified_at,shared,trashed,explicitly_trashed,version,scoped)
 SELECT $1,f.id,$2,f.name,f.mime_type,f.size_bytes,f.quota_bytes,f.md5,f.sha256,f.parent_id,f.target_id,f.created_at,f.modified_at,f.shared,f.trashed,f.explicitly_trashed,f.version,$4
 FROM jsonb_to_recordset($3::jsonb) AS f(id text,name text,mime_type text,size_bytes bigint,quota_bytes bigint,md5 text,sha256 text,parent_id text,target_id text,created_at timestamptz,modified_at timestamptz,shared boolean,trashed boolean,explicitly_trashed boolean,version text)
 ON CONFLICT(account_id,file_id) DO UPDATE SET generation=excluded.generation,name=excluded.name,mime_type=excluded.mime_type,size_bytes=excluded.size_bytes,quota_bytes=excluded.quota_bytes,
 md5=excluded.md5,sha256=excluded.sha256,parent_id=excluded.parent_id,target_id=excluded.target_id,created_at=excluded.created_at,modified_at=excluded.modified_at,shared=excluded.shared,
 trashed=excluded.trashed,explicitly_trashed=excluded.explicitly_trashed,version=excluded.version,scoped=excluded.scoped OR cleanup_items.scoped AND cleanup_items.parent_id=excluded.parent_id`

// saveCleanupFiles stores a page. Names may hold NUL, which jsonb rejects.
func saveCleanupFiles(ctx context.Context, tx *sql.Tx, account, generation uuid.UUID, files []connectors.CleanupFile, scoped bool) error {
	if len(files) == 0 {
		return nil
	}
	seen := map[string]bool{}
	rows := make([]connectors.CleanupFile, 0, len(files))
	for _, f := range files {
		if !seen[f.ID] {
			seen[f.ID] = true
			f.Name = cleanupText(f.Name)
			rows = append(rows, f)
		}
	}
	raw, err := json.Marshal(rows)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, upsertCleanupSQL, account, generation, string(raw), scoped)
	return err
}
