package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// shortcut: 10,000 entries per account and folder, then the listing is marked
// partial. Raise it or index in the background if folders outgrow this.
const poolMaxPages = 100

type poolListing struct {
	items   []connectors.PoolFile
	partial bool
	err     error
}

func listPoolFolder(ctx context.Context, source connectors.GooglePoolSource, folder string) (l poolListing) {
	token := ""
	for range poolMaxPages {
		page, err := source.PoolList(ctx, folder, token)
		if err != nil {
			// Entries of an interrupted listing are no longer proven.
			return poolListing{partial: true, err: err}
		}
		l.items = append(l.items, page.Items...)
		l.partial = l.partial || page.Partial
		if token = page.Next; token == "" {
			return l
		}
	}
	l.partial = true
	return l
}

type poolFileRow struct {
	ID         string     `json:"file_id"`
	Name       string     `json:"name"`
	Mime       string     `json:"mime_type"`
	Folder     bool       `json:"is_folder"`
	Size       *int64     `json:"size_bytes"`
	Modified   *time.Time `json:"modified_at"`
	OwnerID    string     `json:"owner_permission_id"`
	OwnerName  string     `json:"owner_name"`
	OwnerEmail string     `json:"owner_email"`
}

type poolAccessRow struct {
	File     string    `json:"file_id"`
	Account  uuid.UUID `json:"account_id"`
	Download bool      `json:"can_download"`
}

// scan lists folder through every usable member and replaces what the index
// says about it. One row per file ID, one access row per member that saw it.
func (h *poolHandler) scan(ctx context.Context, ws, user uuid.UUID, pool poolView, checks []poolCheck, folder string) error {
	var started time.Time
	if err := h.app.DB.QueryRowContext(ctx, "SELECT clock_timestamp()").Scan(&started); err != nil {
		return err
	}
	google, cancel := context.WithTimeout(ctx, poolGoogleTimeout)
	defer cancel()
	listings := make([]poolListing, len(checks))
	poolEach(len(checks), func(i int) { listings[i] = listPoolFolder(google, checks[i].source, folder) })
	if err := ctx.Err(); err != nil {
		return err
	}

	partial, failed := false, 0
	files, access, seen := []*poolFileRow{}, []poolAccessRow{}, map[string]*poolFileRow{}
	accounts := make([]poolAccount, len(checks))
	for i, l := range listings {
		accounts[i] = checks[i].account
		// A member without access to this subfolder is normal, not partial.
		if s := poolErrorStatus(l.err); l.err != nil && (s == "denied" || s == "missing") {
			continue
		}
		partial = partial || l.partial
		if l.err != nil {
			failed++
		}
		own := map[string]bool{}
		for _, f := range l.items {
			if own[f.ID] { // repeated across Google pages
				continue
			}
			own[f.ID] = true
			access = append(access, poolAccessRow{f.ID, accounts[i].ID, f.CanDownload})
			row := seen[f.ID]
			if row == nil {
				row = &poolFileRow{ID: f.ID, Name: f.Name, Mime: f.MimeType, Folder: f.Folder, Size: f.Size,
					OwnerID: f.Owner.PermissionID, OwnerName: f.Owner.Name, OwnerEmail: f.Owner.Email}
				if !f.ModifiedAt.IsZero() {
					row.Modified = &f.ModifiedAt
				}
				seen[f.ID] = row
				files = append(files, row)
			}
			// Google may hide the owner's address from some members.
			if row.OwnerEmail == "" {
				row.OwnerEmail = f.Owner.Email
			}
		}
	}
	if len(checks) > 0 && failed == len(checks) {
		return driveError(listings[0].err)
	}
	fileJSON, err := json.Marshal(files)
	if err != nil {
		return err
	}
	accessJSON, err := json.Marshal(access)
	if err != nil {
		return err
	}
	return h.tx(ctx, ws, user, func(tx *sql.Tx) error {
		if err := lockPool(ctx, tx, ws, pool.ID); err != nil {
			return err
		}
		if err := lockAccounts(ctx, tx, ws, accounts); err != nil {
			return err
		}
		var newest bool
		err := tx.QueryRowContext(ctx, `INSERT INTO storage_pool_folders(pool_id,folder_id,scanned_at,partial) VALUES($1,$2,$3,$4)
 ON CONFLICT(pool_id,folder_id) DO UPDATE SET scanned_at=excluded.scanned_at,partial=excluded.partial
 WHERE storage_pool_folders.scanned_at<excluded.scanned_at RETURNING true`, pool.ID, folder, started, partial).Scan(&newest)
		if errors.Is(err, sql.ErrNoRows) {
			return nil // a scan that started later already published
		}
		if err != nil {
			return err
		}
		for _, step := range []struct {
			query string
			args  []any
		}{
			{`INSERT INTO storage_pool_files(pool_id,file_id,parent_id,name,mime_type,is_folder,size_bytes,modified_at,owner_permission_id,owner_name,owner_email)
 SELECT $1,file_id,$2,name,mime_type,is_folder,size_bytes,modified_at,owner_permission_id,owner_name,owner_email
 FROM jsonb_to_recordset($3::jsonb) AS f(file_id text,name text,mime_type text,is_folder boolean,size_bytes bigint,modified_at timestamptz,owner_permission_id text,owner_name text,owner_email text)
 ON CONFLICT(pool_id,file_id) DO UPDATE SET parent_id=excluded.parent_id,name=excluded.name,mime_type=excluded.mime_type,is_folder=excluded.is_folder,
 size_bytes=excluded.size_bytes,modified_at=excluded.modified_at,owner_permission_id=excluded.owner_permission_id,owner_name=excluded.owner_name,owner_email=excluded.owner_email`,
				[]any{pool.ID, folder, string(fileJSON)}},
			{`DELETE FROM storage_pool_access x USING storage_pool_files f WHERE (f.pool_id,f.file_id)=(x.pool_id,x.file_id) AND f.pool_id=$1 AND f.parent_id=$2`,
				[]any{pool.ID, folder}},
			// The join drops members removed while Google was answering.
			{`INSERT INTO storage_pool_access(pool_id,file_id,account_id,can_download)
 SELECT $1,x.file_id,x.account_id,x.can_download FROM jsonb_to_recordset($2::jsonb) AS x(file_id text,account_id uuid,can_download boolean)
 JOIN storage_pool_members m ON m.pool_id=$1 AND m.account_id=x.account_id AND m.status IN ('ok','read_only')`,
				[]any{pool.ID, string(accessJSON)}},
			{`DELETE FROM storage_pool_files f WHERE pool_id=$1 AND parent_id=$2
 AND NOT EXISTS(SELECT FROM storage_pool_access x WHERE (x.pool_id,x.file_id)=(f.pool_id,f.file_id))`,
				[]any{pool.ID, folder}},
		} {
			if _, err := tx.ExecContext(ctx, step.query, step.args...); err != nil {
				return err
			}
		}
		return nil
	})
}

// poolFileOrders whitelists the sort values. Folders always come first, and
// the name and file ID break ties so pages stay stable.
var poolFileOrders = map[string]string{
	"name":     "",
	"modified": "modified_at DESC NULLS LAST,",
	"uploaded": "uploaded_at DESC NULLS LAST,modified_at DESC NULLS LAST,",
}

func (h *poolHandler) Files(c fiber.Ctx) error {
	ws, user, id, err := h.poolScope(c)
	if err != nil {
		return err
	}
	offset, err := strconv.ParseInt(c.Query("offset", "0"), 10, 32)
	if err != nil || offset < 0 {
		return apperr.New(apperr.KindBadRequest, "Invalid offset")
	}
	limit, err := strconv.Atoi(c.Query("limit", "50"))
	if err != nil || limit < 1 {
		return apperr.New(apperr.KindBadRequest, "Invalid limit")
	}
	limit = min(limit, 100)
	order, ok := poolFileOrders[c.Query("sort", "name")]
	if !ok {
		return apperr.New(apperr.KindBadRequest, "Invalid sort")
	}
	folder := ""
	if raw := c.Query("folder_id"); raw != "" {
		if folder, err = parsePoolFolder(raw); err != nil {
			return err
		}
	}
	ctx, cancel := context.WithTimeout(c.Context(), 2*time.Minute)
	defer cancel()
	pool, checks, err := h.verify(ctx, ws, user, id)
	if err != nil {
		return err
	}
	if folder == "" {
		folder = pool.FolderID
	}
	crumbs, err := h.path(ctx, pool, checks, folder)
	if err != nil {
		return err
	}
	fresh := false
	if offset > 0 {
		err := h.app.DB.QueryRowContext(ctx, `SELECT scanned_at > clock_timestamp()-interval '60 seconds' FROM storage_pool_folders WHERE pool_id=$1 AND folder_id=$2`, id, folder).Scan(&fresh)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
	}
	// With no usable member there is nothing to list, and nothing to forget.
	if !fresh && len(checks) > 0 {
		if err := h.scan(ctx, ws, user, pool, checks, folder); err != nil {
			return err
		}
	}
	usable := make([]string, len(checks))
	for i, check := range checks {
		usable[i] = check.account.ID.String()
	}
	var data json.RawMessage
	var total int
	var partial bool
	err = h.tx(ctx, ws, user, func(tx *sql.Tx) error {
		// Access counts only through members proven usable by this request
		// that are still connected when the page is read.
		if err := tx.QueryRowContext(ctx, `WITH RECURSIVE usable AS (
 SELECT m.account_id FROM storage_pool_members m JOIN storage_accounts a ON a.id=m.account_id JOIN providers p ON p.id=a.provider_id
 WHERE m.pool_id=$1 AND m.account_id=ANY($3::uuid[]) AND m.status IN ('ok','read_only') AND a.workspace_id=$6 AND `+activeCategoryAccount+poolRoot+`
 ), visible AS (
 SELECT f.*,x.accounts,x.download,u.uploaded_at FROM storage_pool_files f JOIN LATERAL (
 SELECT jsonb_agg(account_id ORDER BY account_id) AS accounts,bool_or(can_download) AS download
 FROM storage_pool_access x JOIN usable USING(account_id) WHERE (x.pool_id,x.file_id)=(f.pool_id,f.file_id)
 ) x ON x.accounts IS NOT NULL LEFT JOIN (
 SELECT file_id,max(finished_at) AS uploaded_at FROM storage_pool_uploads WHERE pool_id=$1 AND state='completed' GROUP BY file_id
 ) u ON u.file_id=f.file_id WHERE f.pool_id=$1 AND f.parent_id=$2
 ), page AS (
 SELECT *,row_number() OVER (ORDER BY is_folder DESC,`+order+`lower(name),name,file_id) AS n FROM visible
 ORDER BY n LIMIT $4 OFFSET $5
 ), roots AS (
 SELECT o.account_id,v.file_id FROM page v JOIN storage_pool_members o ON o.pool_id=v.pool_id AND o.permission_id=v.owner_permission_id
 JOIN usable USING(account_id) WHERE v.is_folder
 )`+emptyTrees+`
 SELECT (SELECT count(*) FROM visible),coalesce((SELECT jsonb_agg(jsonb_build_object(
 'empty_subtree',e.descendants>=0,'id',v.file_id,'name',v.name,'mime_type',v.mime_type,'is_folder',v.is_folder,'size_bytes',v.size_bytes,'parent_id',v.parent_id,'modified_at',v.modified_at,'uploaded_at',v.uploaded_at,
 'owner',CASE WHEN v.owner_name<>'' OR v.owner_email<>'' OR o.account_id IS NOT NULL THEN jsonb_build_object('name',v.owner_name,'email',v.owner_email,'account_id',o.account_id) END,
 'can_download',v.download,'account_ids',v.accounts) ORDER BY v.n)
 FROM page v LEFT JOIN storage_pool_members o ON o.pool_id=v.pool_id AND o.permission_id=v.owner_permission_id LEFT JOIN empties e ON e.account_id=o.account_id AND e.file_id=v.file_id),'[]'::jsonb)`,
			id, folder, usable, limit, offset, ws).Scan(&total, &data); err != nil {
			return err
		}
		err := tx.QueryRowContext(ctx, `SELECT partial FROM storage_pool_folders WHERE pool_id=$1 AND folder_id=$2`, id, folder).Scan(&partial)
		if errors.Is(err, sql.ErrNoRows) && len(checks) == 0 {
			return nil // never scanned, reported as partial below
		}
		return err
	})
	if err != nil {
		return err
	}
	accounts := []fiber.Map{}
	for _, m := range pool.Members {
		accounts = append(accounts, fiber.Map{"account_id": m.AccountID, "status": m.Status})
	}
	return dtos.Response(c, fiber.StatusOK, data, dtos.Metadata{"total": total, "offset": offset, "limit": limit,
		"partial": partial || len(checks) < len(pool.Members), "breadcrumbs": crumbs, "accounts": accounts}, "")
}
