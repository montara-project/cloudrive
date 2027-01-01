package handlers

import (
	"cmp"
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"
	"sync"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"
	"github.com/google/uuid"
)

func (h *s3GatewayHandler) mergeGoogleRecent(ctx context.Context, ws uuid.UUID, q dtos.ListQuery, result *recentListing) (int, int, error) {
	var failed, partial int
	var files []RecentFile
	var mu sync.Mutex
	const batch = 100
	for offset := 0; ; offset += batch {
		accounts, err := h.app.Repositories.StorageAccount.ListByWorkspace(ctx, ws, repositories.ListParams{Sorted: "id:asc", Offset: offset, Limit: batch})
		if err != nil {
			return 0, 0, err
		}
		var wg sync.WaitGroup
		slots := make(chan struct{}, 4)
		for _, account := range accounts {
			slots <- struct{}{}
			wg.Go(func() {
				defer func() { <-slots }()
				ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
				defer cancel()
				listing, err := h.recentAccount(ctx, ws, account.ID, q)
				mu.Lock()
				defer mu.Unlock()
				if err != nil {
					failed++
					return
				}
				partial += listing.partial
				files = append(files, listing.files...)
			})
		}
		wg.Wait()
		if len(accounts) < batch {
			result.addGoogle(files, q)
			return failed, partial, nil
		}
	}
}

// addGoogle counts each file once. It needs the files of all accounts.
func (r *recentListing) addGoogle(files []RecentFile, q dtos.ListQuery) {
	files = dedupeGoogleRecent(files)
	r.total += len(files)
	r.files = append(r.files, files...)
	r.keepNewest(q)
}

// dedupeGoogleRecent keeps one row per Drive file: the account that knows its
// path, else its owner. The owner is the uploader until a record says otherwise.
func dedupeGoogleRecent(files []RecentFile) []RecentFile {
	slices.SortFunc(files, func(a, b RecentFile) int {
		rank := func(f RecentFile) int {
			switch {
			case !f.Unlinked:
				return 0
			case f.UploaderAccountID != "":
				return 1
			}
			return 2
		}
		return cmp.Or(rank(a)-rank(b), strings.Compare(a.StorageAccountID, b.StorageAccountID))
	})
	out := make([]RecentFile, 0, len(files))
	index := map[string]int{}
	for _, f := range files {
		i, ok := index[f.ID]
		if !ok {
			index[f.ID] = len(out)
			out = append(out, f)
			continue
		}
		if out[i].UploaderAccountID == "" {
			out[i].UploaderAccountID, out[i].UploaderName = f.UploaderAccountID, f.UploaderName
		}
		out[i].ancestors = append(out[i].ancestors, f.ancestors...)
	}
	return out
}

// tagRecentUploaders applies what Cloudrive recorded: the account of a pool
// upload, else the first owner before an ownership transfer.
func tagRecentUploaders(ctx context.Context, db *sql.DB, ws uuid.UUID, files []RecentFile) error {
	entries, ids := map[string]*RecentFile{}, []string{}
	for i := range files {
		if f := &files[i]; f.ProviderSlug == "google_drive" {
			entries[f.ID], ids = f, append(ids, f.ID)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	rows, err := db.QueryContext(ctx, `SELECT DISTINCT ON (r.file_id) r.file_id,a.id,COALESCE(NULLIF(a.account_email,''),a.display_name) FROM (
 SELECT u.file_id,u.account_id,0 AS source,u.id FROM storage_pool_uploads u JOIN storage_pools sp ON sp.id=u.pool_id
 WHERE sp.workspace_id=$1 AND u.state='completed' AND u.file_id=ANY($2::text[])
 UNION ALL SELECT file_id,source_account_id,1,id FROM balance_ownerships
 WHERE workspace_id=$1 AND state='completed' AND file_id=ANY($2::text[])
 ) r JOIN storage_accounts a ON a.id=r.account_id AND a.workspace_id=$1 AND a.deleted_at IS NULL
 ORDER BY r.file_id,r.source,r.id`, ws, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var file, account, name string
		if err := rows.Scan(&file, &account, &name); err != nil {
			return err
		}
		entries[file].UploaderAccountID, entries[file].UploaderName = account, name
	}
	return rows.Err()
}

// tagRecentPools names the pools whose folder is above each Google file.
func tagRecentPools(ctx context.Context, db *sql.DB, ws uuid.UUID, files []RecentFile) error {
	folders := []string{}
	for _, f := range files {
		folders = append(folders, f.ancestors...)
	}
	if len(folders) == 0 {
		return nil
	}
	rows, err := db.QueryContext(ctx, `SELECT id,name,folder_id FROM storage_pools
 WHERE workspace_id=$1 AND folder_id=ANY($2::text[]) ORDER BY lower(name),id`, ws, folders)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var pool categoryPool
		var folder string
		if err := rows.Scan(&pool.ID, &pool.Name, &folder); err != nil {
			return err
		}
		for i := range files {
			if slices.Contains(files[i].ancestors, folder) {
				files[i].Pools = append(files[i].Pools, pool)
			}
		}
	}
	return rows.Err()
}

func (h *s3GatewayHandler) recentAccount(ctx context.Context, ws, id uuid.UUID, q dtos.ListQuery) (recentListing, error) {
	a, p, err := h.app.Repositories.StorageAccount.GetWithProvider(ctx, id)
	if err != nil || p.Slug != "google_drive" {
		return recentListing{}, err
	}
	if !googleAvailable(ws, a, p) {
		return recentListing{}, connectors.ErrDenied
	}
	conn, err := ConnectorRegistry(h.app).For(ctx, connectors.AccountInput{ID: id, Settings: a.Settings}, p.Protocol, p.Slug)
	if err != nil {
		return recentListing{}, err
	}
	source, ok := conn.(connectors.MetadataLister)
	if !ok {
		return recentListing{}, connectors.ErrNotSupported
	}
	return googleRecent(ctx, a, source, q)
}

func googleRecent(ctx context.Context, a models.StorageAccount, source connectors.MetadataLister, q dtos.ListQuery) (recentListing, error) {
	var result recentListing
	seen := map[string]bool{}
	token := ""
	for range recentPageLimit {
		if seen[token] {
			return result, errors.New("repeated Google page token")
		}
		seen[token] = true
		page, err := source.Metadata(ctx, "recent", "", token)
		if err != nil {
			if result.total == 0 {
				return result, err
			}
			result.partial = 1
			return result, nil
		}
		if page.Partial {
			result.partial = 1
		}
		for i, entry := range metadataEntries(page, a) {
			file := RecentFile{
				Type: entry.Type, ReadOnly: entry.ReadOnly, Shortcut: entry.Shortcut,
				Starred: entry.Starred, ID: entry.ID, Key: page.Items[i].Key,
				Size: entry.Size, LastModified: entry.LastModified, ContentType: entry.ContentType,
				StorageAccountID: entry.AccountID, AccountName: entry.AccountName,
				ProviderSlug: entry.ProviderSlug, Unlinked: entry.Unlinked, ancestors: entry.ancestors,
			}
			if page.Items[i].OwnedByMe {
				file.UploaderAccountID, file.UploaderName = entry.AccountID, entry.AccountName
			}
			result.files = append(result.files, file)
			result.total++
		}
		token = page.Next
		if token == "" {
			return result, nil
		}
		// Google sorts newest first. One extra result enables the next page.
		if result.total-q.Offset > q.Limit {
			return result, nil
		}
	}
	result.partial = 1
	return result, nil
}
