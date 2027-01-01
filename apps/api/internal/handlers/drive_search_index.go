package handlers

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"time"

	"cloudrive/api/internal/dtos"
	"github.com/google/uuid"
)

const (
	// Google delta scans publish every minute, other providers rescan on a
	// schedule that grows with their size. Past this age, search live again.
	searchIndexFresh = 30 * time.Minute
	// An older index never fills in for a live search that failed.
	searchIndexKeep = 24 * time.Hour
	// Marks a Google cursor that continues the folder search of an indexed account.
	searchFoldersToken = "folders:"
)

// searchIndex is what the category index holds for one account.
type searchIndex struct {
	fresh   bool // complete and recent enough to replace the live file search
	more    bool // the newest driveListCap matches only
	updated time.Time
	entries []DriveEntry
}

// searchIndexed matches names in the category index. One statement checks the
// membership, the accounts and their access mappings against the same snapshot.
func (h *s3GatewayHandler) searchIndexed(ctx context.Context, owner categoryOwner, accounts []accountWithProvider, term string) (map[string]*searchIndex, error) {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	byID := make(map[string]accountWithProvider, len(accounts))
	ids := make([]string, 0, len(accounts))
	for _, a := range accounts {
		byID[a.ID.String()] = a
		ids = append(ids, a.ID.String())
	}
	// Rank Google matches across the requested accounts once. Join eligible accounts
	// before returning results and load paths only for the newest matches.
	rows, err := h.app.DB.QueryContext(ctx, `WITH eligible AS (
 SELECT a.id,p.slug,LEAST(s.updated_at,drives.oldest) AS updated,
 s.indexed AND NOT s.partial AND s.failure='' AND LEAST(s.updated_at,drives.oldest)>now()-make_interval(secs=>$6)
 AND (p.slug<>'google_drive' OR COALESCE(a.settings->>'root_folder_id','') NOT IN ('','root') OR COALESCE(drives.ready,false)) AS fresh
 FROM workspaces w
 JOIN organization_members m ON m.organization_id=w.organization_id AND m.user_id=$2
 JOIN storage_accounts a ON a.workspace_id=w.id
 JOIN providers p ON p.id=a.provider_id
 JOIN category_scans s ON s.account_id=a.id
 LEFT JOIN LATERAL (
 SELECT min(updated_at) AS oldest,bool_or(drive_id='') AND bool_and(indexed AND failure='') AS ready
 FROM category_drive_scans WHERE account_id=a.id
 ) drives ON true
 WHERE w.id=$1 AND w.deleted_at IS NULL AND a.id=ANY($3::uuid[]) AND `+activeCategoryAccount+`
 AND NOT a.category_paused AND s.failure<>'denied' AND LEAST(s.updated_at,drives.oldest)>now()-make_interval(secs=>$7)
 ), ranked AS (
 SELECT x.account_id,o.id AS object_id,x.path_id,d.drive_name,
 row_number() OVER (PARTITION BY x.account_id ORDER BY (o.entry->>'last_modified')::timestamptz DESC NULLS LAST) AS pos
 FROM category_access x
 JOIN category_objects o ON o.id=x.object_id AND o.workspace_id=$1
 LEFT JOIN category_drive_scans d ON d.account_id=x.account_id AND d.drive_id=x.scan_drive AND x.scan_drive<>''
 WHERE EXISTS(SELECT FROM eligible WHERE slug='google_drive') AND x.account_id=ANY($3::uuid[]) AND strpos(o.search_name,$4)>0
 AND (x.scan_drive='' OR d.drive_id IS NOT NULL) AND`+notVirtualBlob("o.search_name")+`
 )
 (SELECT a.id,a.updated,a.fresh,o.entry||h.entry,COALESCE(r.drive_name,'')
 FROM eligible a LEFT JOIN ranked r ON r.account_id=a.id AND r.pos<=$5
 LEFT JOIN category_objects o ON o.id=r.object_id
 LEFT JOIN category_paths h ON h.id=r.path_id
 WHERE a.slug='google_drive' ORDER BY a.id,r.pos)
 UNION ALL
 SELECT a.id,a.updated,a.fresh,f.entry,'' FROM eligible a
 LEFT JOIN LATERAL (
 SELECT l.entry FROM category_local_files l
 WHERE l.account_id=a.id AND strpos(l.search_name,$4)>0
 AND`+notVirtualBlob("concat(l.entry->>'prefix',l.entry->>'name')")+`
 ORDER BY (l.entry->>'last_modified')::timestamptz DESC NULLS LAST LIMIT $5
 ) f ON true WHERE a.slug<>'google_drive'`,
		categoryPlan, owner.workspace, owner.user, ids, term, driveListCap+1, searchIndexFresh.Seconds(), searchIndexKeep.Seconds())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	found := map[string]*searchIndex{}
	for rows.Next() {
		var account uuid.UUID
		var at time.Time
		var fresh bool
		var raw []byte
		var driveName string
		if err := rows.Scan(&account, &at, &fresh, &raw, &driveName); err != nil {
			return nil, err
		}
		id := account.String()
		a, idx := byID[id], found[id]
		if idx == nil {
			idx = &searchIndex{fresh: fresh, updated: at}
			found[id] = idx
		}
		if raw == nil {
			continue
		}
		if len(idx.entries) == driveListCap {
			idx.more = true
			// Google can page through the rest. Other live searches stop at the same cap.
			if a.Provider.Slug == "google_drive" {
				idx.fresh = false
			}
			continue
		}
		var f DriveEntry
		if err := json.Unmarshal(raw, &f); err != nil {
			return nil, err
		}
		f.DriveName = driveName
		f.AccountID, f.AccountName, f.ProviderSlug = id, accountLabel(a.StorageAccount), a.Provider.Slug
		idx.entries = append(idx.entries, f)
	}
	return found, rows.Err()
}

// liveSearch drops accounts the index answers alone. A fresh Google account
// stays for its folders and shortcuts, which the index does not store.
func liveSearch(accounts []accountWithProvider, index map[string]*searchIndex, tokens map[string]string) ([]accountWithProvider, map[string]string) {
	next := map[string]string{}
	var live []accountWithProvider
	for _, a := range accounts {
		id := a.ID.String()
		next[id] = tokens[id]
		if idx := index[id]; idx != nil && idx.fresh {
			if a.Provider.Slug != "google_drive" {
				continue
			}
			next[id] = searchFoldersToken
		}
		live = append(live, a)
	}
	return live, next
}

// mergeSearchIndex adds indexed files the live search did not return. An index
// that is not fresh only fills in for a live search that failed or was cut short.
// A provider that denies access also hides what was indexed before.
func mergeSearchIndex(result *driveCollection, accounts []accountWithProvider, index map[string]*searchIndex) dtos.Metadata {
	key := func(e DriveEntry) string {
		if e.ProviderSlug == "google_drive" {
			return e.AccountID + ":" + e.ID
		}
		return e.AccountID + ":" + e.Prefix + e.Name
	}
	seen := make(map[string]bool, len(result.entries))
	for _, e := range result.entries {
		seen[key(e)] = true
	}
	short := slices.Clone(result.truncated)
	denied := map[string]bool{}
	for _, f := range result.failed {
		short = append(short, f.AccountID)
		denied[f.AccountID] = f.Reason == "denied"
	}
	var oldest time.Time
	indexed, live := 0, len(accounts)
	for _, a := range accounts {
		id := a.ID.String()
		idx := index[id]
		if idx == nil || denied[id] || !idx.fresh && !slices.Contains(short, id) {
			continue
		}
		indexed++
		if idx.fresh {
			live--
			if idx.more {
				result.truncated = append(result.truncated, id)
			}
		}
		if oldest.IsZero() || idx.updated.Before(oldest) {
			oldest = idx.updated
		}
		for _, e := range idx.entries {
			if !seen[key(e)] {
				result.entries = append(result.entries, e)
			}
		}
	}
	meta := dtos.Metadata{"indexed_accounts": indexed, "live_accounts": live}
	if indexed > 0 {
		meta["index_updated_at"] = oldest.UTC().Format(time.RFC3339)
	}
	return meta
}

// googleSearchView splits a cursor into the provider view and its page token.
func googleSearchView(token string) (string, string) {
	if rest, ok := strings.CutPrefix(token, searchFoldersToken); ok {
		return "search-folders", rest
	}
	return "search", token
}
