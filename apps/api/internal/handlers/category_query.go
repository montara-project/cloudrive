package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"regexp"
	"strings"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

var categoryDriveID = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,256}$`)

func validCategorySource(source, drive string) bool {
	switch source {
	case "", "my_drive", "shared_with_me", "unlinked":
		return drive == ""
	case "shared_drive":
		return drive == "" || categoryDriveID.MatchString(drive)
	}
	return false
}

type categorySelection struct {
	source, drive string
	pool          uuid.NullUUID
}
type categorySourceProgress struct {
	AccountID string `json:"account_id"`
	Source    string `json:"source"`
	DriveID   string `json:"drive_id,omitempty"`
	DriveName string `json:"drive_name,omitempty"`
	Files     int    `json:"files"`
	Indexed   bool   `json:"indexed"`
	Indexing  bool   `json:"indexing"`
	Failure   string `json:"failure,omitempty"`
	UpdatedAt string `json:"updated_at,omitempty"`
}

type categoryProgress struct {
	AccountID    string `json:"account_id"`
	AccountName  string `json:"account_name"`
	ProviderSlug string `json:"provider_slug"`
	Queued       bool   `json:"queued"`
	Files        int    `json:"files"`
	More         bool   `json:"more"`
	UpdatedAt    string `json:"updated_at,omitempty"`
}

func categoryFilter(raw string) []string {
	if raw == "" {
		return nil
	}
	parts := strings.Split(raw, ",")
	for i := range parts {
		parts[i] = strings.TrimSpace(parts[i])
	}
	return parts
}

type syncAccount struct {
	AccountID    string `json:"account_id"`
	AccountName  string `json:"account_name"`
	ProviderSlug string `json:"provider_slug"`
	Files        int    `json:"files"`
	Status       string `json:"status"`
	UpdatedAt    string `json:"updated_at,omitempty"`
	Failure      string `json:"failure,omitempty"`
}

type categorySnapshot struct {
	monitor   []syncAccount
	canManage bool
	folder    string // Google folder of the selected pool
	accounts  []accountWithProvider
	epochs    []uuid.UUID
	metadata  dtos.Metadata
}

type categoryQueryer interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

// Each event takes a fresh snapshot of membership, filters and scan counters.
// No file rows or checkpoints are needed, even while the scan is in progress.
func (h *s3GatewayHandler) categoryStatus(ctx context.Context, owner categoryOwner, accounts, providers string, selection ...categorySelection) (dtos.Metadata, error) {
	var filter categorySelection
	if len(selection) > 0 {
		filter = selection[0]
	}
	snapshot, err := readCategorySnapshot(ctx, h.app.DB, owner, accounts, providers, filter, false)
	return snapshot.metadata, err
}

func readCategorySnapshot(ctx context.Context, db categoryQueryer, owner categoryOwner, accounts, providers string, filter categorySelection, monitor bool) (categorySnapshot, error) {
	// The outer join yields one NULL account for an authorized empty scope,
	// and no rows at all for a revoked membership or deleted workspace.
	rows, err := db.QueryContext(ctx, `SELECT src.id,COALESCE(src.display_name,''),src.account_email,
 COALESCE(src.slug,''),src.category_epoch,COALESCE(s.indexed,false),COALESCE(s.partial,false),
 COALESCE(s.failure,''),s.account_id IS NULL,COALESCE(s.file_count,0),s.updated_at,
 COALESCE(discovery.failure,''),COALESCE(discovery.indexed,false),
 CASE WHEN src.slug='google_drive' THEN (
 SELECT jsonb_agg(jsonb_build_object('source',streams.source,'drive_id',streams.drive_id,
 'drive_name',streams.drive_name,'files',COALESCE(c.files,0),'indexed',streams.indexed,
 'failure',streams.failure,'updated_at',streams.updated_at) ORDER BY streams.source,streams.drive_id)
 FROM (
 SELECT kind AS source,'' AS drive_id,'' AS drive_name,s.indexed,s.failure,s.updated_at
 FROM unnest(ARRAY['my_drive','shared_with_me','unlinked']) kind WHERE kind='my_drive' OR src.full_root
 UNION ALL
 SELECT 'shared_drive',d.drive_id,d.drive_name,d.indexed,d.failure,d.updated_at
 FROM category_drive_scans d WHERE d.account_id=src.id AND d.drive_id<>'' AND d.failure<>'denied' AND src.full_root
 ) streams LEFT JOIN category_source_counts c ON c.account_id=src.id AND c.source=streams.source AND c.scan_drive=streams.drive_id
 ) ELSE '[]'::jsonb END,
 m.role IN ('owner','admin'),coalesce(src.category_paused,false),coalesce(mon.status,'queued'),coalesce(mon.reason,''),mon.updated_at,
 (SELECT folder_id FROM storage_pools WHERE id=$7 AND workspace_id=scope.id)
 FROM workspaces scope
 JOIN organization_members m ON m.organization_id=scope.organization_id AND m.user_id=$2
 LEFT JOIN (SELECT a.id,a.workspace_id,a.display_name,a.account_email,p.slug,a.category_epoch,a.category_paused,
 COALESCE(a.settings->>'root_folder_id','') IN ('','root') AS full_root
 FROM storage_accounts a JOIN providers p ON p.id=a.provider_id
 WHERE `+activeCategoryAccount+` AND a.workspace_id=$1 AND ($3::text[] IS NULL OR a.id::text=ANY($3))
 AND ($4::text[] IS NULL OR p.slug=ANY($4)) AND ($5::text='' OR p.slug='google_drive')
 AND ($5 IN ('','my_drive') OR COALESCE(a.settings->>'root_folder_id','') IN ('','root'))
 AND ($7::uuid IS NULL OR EXISTS(SELECT FROM storage_pool_members pm WHERE pm.pool_id=$7 AND pm.account_id=a.id AND `+categoryPoolMember+poolRoot+`))) src ON src.workspace_id=scope.id
 LEFT JOIN category_scans s ON s.account_id=src.id
 LEFT JOIN category_monitor mon ON mon.account_id=src.id AND $6
 LEFT JOIN category_drive_scans discovery ON discovery.account_id=src.id AND discovery.drive_id=''
 WHERE scope.id=$1 AND scope.deleted_at IS NULL ORDER BY src.id`,
		owner.workspace, owner.user, categoryFilter(accounts), categoryFilter(providers), filter.source, monitor, filter.pool)
	if err != nil {
		return categorySnapshot{}, err
	}
	defer rows.Close()
	snapshot := categorySnapshot{monitor: []syncAccount{}}
	sources := []categorySourceProgress{}
	authorized := false
	failed := []driveFailure{}
	indexed := 0
	pending := []categoryProgress{}
	partial := false
	for rows.Next() {
		authorized = true
		var id uuid.NullUUID
		var a accountWithProvider
		var epoch uuid.UUID
		var ready, incomplete bool
		var reason string
		var queued bool
		var files int
		var raw []byte
		var discoveryFailure string
		var discovered bool
		var updated, latest sql.NullTime
		var paused bool
		var account syncAccount
		var folder sql.NullString
		if err := rows.Scan(&id, &a.DisplayName, &a.AccountEmail, &a.Provider.Slug, &epoch, &ready, &incomplete, &reason, &queued, &files, &updated, &discoveryFailure, &discovered, &raw, &snapshot.canManage, &paused, &account.Status, &account.Failure, &latest, &folder); err != nil {
			return categorySnapshot{}, err
		}
		if filter.pool.Valid {
			if !snapshot.canManage {
				return categorySnapshot{}, apperr.ErrForbidden
			}
			if !folder.Valid {
				return categorySnapshot{}, apperr.ErrNotFound
			}
			snapshot.folder = folder.String
		}
		if !id.Valid {
			continue
		}
		a.ID = id.UUID
		if monitor {
			account.AccountID = a.ID.String()
			account.AccountName = accountLabel(a.StorageAccount)
			account.ProviderSlug = a.Provider.Slug
			account.Files = files
			if paused {
				account.Status = "paused"
			}
			if latest.Valid {
				account.UpdatedAt = latest.Time.UTC().Format(time.RFC3339Nano)
			}
			snapshot.monitor = append(snapshot.monitor, account)
		}
		var streams []categorySourceProgress
		if err := json.Unmarshal(raw, &streams); err != nil {
			return categorySnapshot{}, err
		}
		busy := !ready && reason == ""
		if len(streams) > 0 {
			if filter.source != "" {
				files = 0
				ready = true
				busy = false
				incomplete = false
				if reason != "denied" {
					reason = ""
				}
			}
			for _, src := range streams {
				src.AccountID = a.ID.String()
				// A failed first discovery blocks these streams in nextGoogle.
				// Report the dependency instead of leaving a perpetual spinner.
				if src.Source == "shared_drive" && !discovered && !src.Indexed && src.Failure == "" {
					src.Failure = discoveryFailure
				}
				src.Indexing = !paused && !src.Indexed && src.Failure == ""
				sources = append(sources, src)
				if filter.source != "" && (src.Source != filter.source || filter.drive != "" && src.DriveID != filter.drive) {
					continue
				}
				if filter.source != "" {
					files += src.Files
				}
				ready = ready && src.Indexed
				busy = busy || src.Indexing
				if reason == "" {
					reason = src.Failure
				}
			}
			if filter.source == "" || filter.source == "shared_drive" {
				if discoveryFailure != "" {
					reason = discoveryFailure
					incomplete = true
				}
				if !discovered && filter.source == "shared_drive" && reason == "" {
					busy = true
					ready = false
				}
			}
		}
		if ready {
			indexed++
		} else if busy && !paused {
			progress := categoryProgress{
				AccountID: a.ID.String(), AccountName: accountLabel(a.StorageAccount),
				ProviderSlug: a.Provider.Slug, Queued: queued, Files: files,
			}
			if updated.Valid {
				progress.UpdatedAt = updated.Time.UTC().Format(time.RFC3339Nano)
			}
			pending = append(pending, progress)
		}
		partial = partial || incomplete || reason != ""
		if reason != "" {
			failed = append(failed, driveFailure{a.ID.String(), accountLabel(a.StorageAccount), a.Provider.Slug, reason})
		}
		snapshot.accounts = append(snapshot.accounts, a)
		snapshot.epochs = append(snapshot.epochs, epoch)
	}
	if err := rows.Err(); err != nil {
		return categorySnapshot{}, err
	}
	if !authorized {
		return categorySnapshot{}, sql.ErrNoRows
	}
	snapshot.metadata = dtos.Metadata{"sources": sources, "partial": partial, "retryable": false, "failed_accounts": failed,
		"indexing": len(pending) > 0, "indexing_accounts": pending, "indexed_accounts": indexed, "total_accounts": len(snapshot.accounts)}
	return snapshot, nil
}

// Read permissions, labels, progress and rows from one PostgreSQL snapshot.
// A new page rechecks access and epochs, but normal scan progress keeps
// the cursor usable. Object identity is independent of sort-sensitive names.
func (h *s3GatewayHandler) indexedCategories(c fiber.Ctx, owner categoryOwner, kind, q string, pool uuid.NullUUID) error {
	ctx, cancel := context.WithTimeout(c.Context(), 5*time.Second)
	defer cancel()
	tx, err := h.app.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		return err
	}
	defer tx.Rollback()
	filter := categorySelection{c.Query("source"), c.Query("drive_id"), pool}
	snapshot, err := readCategorySnapshot(ctx, tx, owner, c.Query("accounts"), c.Query("providers"), filter, false)
	if err == sql.ErrNoRows {
		return apperr.ErrForbidden
	}
	if err != nil {
		return err
	}
	var googleIDs, otherIDs []string
	byID := make(map[uuid.UUID]accountWithProvider, len(snapshot.accounts))
	for _, a := range snapshot.accounts {
		if a.Provider.Slug == "google_drive" {
			googleIDs = append(googleIDs, a.ID.String())
		} else {
			otherIDs = append(otherIDs, a.ID.String())
		}
		byID[a.ID] = a
	}
	scope := categoryScope(c, owner.workspace, snapshot.accounts, 0, snapshot.epochs...)
	var pos categoryPosition
	if key := c.Query("cursor"); key != "" {
		var ok bool
		pos, ok = h.categories.load(key, scope)
		if !ok {
			return apperr.New(apperr.KindBadRequest, "Invalid or expired cursor")
		}
	}
	kinds := categoryGroups[kind]
	if len(kinds) == 0 && kind != "" {
		kinds = []string{kind}
	}
	// The cursor tracks the identity group, not the winning Google account.
	// Filtering first permits an individually shared copy when the member
	// account is excluded. Non-Google keys remain account-local.
	// Keep the original account/key index path for other providers. Bound
	// each branch before merging and sort only narrow keys for Google.
	args := []any{categoryPlan, googleIDs, kinds, pos.lastAccount, pos.lastKey, q, filter.source, filter.drive, otherIDs, owner.workspace}
	inPool := ""
	if pool.Valid {
		args = append(args, snapshot.folder)
		inPool = " AND x.path_id IN (SELECT id FROM category_paths WHERE workspace_id=$9 AND ancestors @> ARRAY[$10::text])"
	}
	rows, err := tx.QueryContext(ctx, `WITH winners AS (
 (SELECT DISTINCT ON (o.object_key) x.account_id,o.object_key,'00000000-0000-0000-0000-000000000000'::uuid AS identity_account,o.id AS object_id
 FROM category_objects o JOIN category_access x ON x.object_id=o.id
 WHERE $3::uuid='00000000-0000-0000-0000-000000000000' AND o.workspace_id=$9 AND x.account_id=ANY($1::uuid[])
 AND o.object_key>$4 AND ($2::text[] IS NULL OR o.category=ANY($2))
 AND ($5::text='' OR strpos(o.search_name,$5)>0) AND`+notVirtualBlob("o.search_name")+`
 AND ($6::text='' OR x.source=$6)
 AND ($7::text='' OR x.scan_drive=$7)`+inPool+`
 ORDER BY o.object_key,(x.scan_drive<>'') DESC,(x.source='my_drive') DESC,x.account_id LIMIT 101)
 UNION ALL
 (SELECT account_id,object_key,account_id,NULL FROM category_local_files
 WHERE account_id=ANY($8::uuid[]) AND category=ANY($2)
 AND (account_id,object_key)>($3,$4) AND ($5='' OR strpos(search_name,$5)>0) AND`+notVirtualBlob("concat(entry->>'prefix',entry->>'name')")+`
 ORDER BY account_id,object_key LIMIT 101)
 )
 SELECT w.account_id,w.object_key,COALESCE(o.category,f.category),COALESCE(o.entry||h.entry,f.entry),w.identity_account,COALESCE(d.drive_name,'')
 FROM winners w LEFT JOIN category_objects o ON o.id=w.object_id
 LEFT JOIN category_access x ON x.object_id=w.object_id AND x.account_id=w.account_id
 LEFT JOIN category_paths h ON h.id=x.path_id
 LEFT JOIN category_local_files f ON w.object_id IS NULL AND f.account_id=w.account_id AND f.object_key=w.object_key
 LEFT JOIN category_drive_scans d ON d.account_id=w.account_id AND d.drive_id=x.scan_drive AND x.scan_drive<>''
 WHERE COALESCE(x.scan_drive,'')='' OR d.drive_id IS NOT NULL
 ORDER BY w.identity_account,w.object_key LIMIT 101`, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	data := []categoryEntry{}
	next := ""
	for rows.Next() {
		if len(data) == 100 {
			next = h.categories.save(owner, scope, pos)
			break
		}
		var raw []byte
		var category, driveName string
		var accountID uuid.UUID
		if err := rows.Scan(&accountID, &pos.lastKey, &category, &raw, &pos.lastAccount, &driveName); err != nil {
			return err
		}
		var f DriveEntry
		if err := json.Unmarshal(raw, &f); err != nil {
			return err
		}
		a := byID[accountID]
		f.DriveName = driveName
		if a.Provider.Slug == "google_drive" && f.Source == "" {
			f.Source = "my_drive"
		}
		f.AccountID, f.AccountName, f.ProviderSlug = a.ID.String(), accountLabel(a.StorageAccount), a.Provider.Slug
		data = append(data, categoryEntry{DriveEntry: f, Prefix: f.Prefix, Category: category})
	}
	if err := rows.Close(); err != nil {
		return err
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if snapshot.canManage {
		if err := tagCategoryPools(ctx, tx, owner.workspace, googleIDs, filter, data); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}

	signThumbnails(h.app.Config.App.Secret, owner, data, time.Now())
	c.Set("Cache-Control", "private, no-store")
	snapshot.metadata["next_cursor"] = next
	return dtos.List(c, data, snapshot.metadata)
}
