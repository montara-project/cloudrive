package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type categoryProgress struct {
	AccountID    string `json:"account_id"`
	AccountName  string `json:"account_name"`
	ProviderSlug string `json:"provider_slug"`
	Queued       bool   `json:"queued"`
	Files        int    `json:"files"`
	More         bool   `json:"more"`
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

// Read permissions, labels, progress and rows from one PostgreSQL snapshot.
// A new page rechecks access and epochs, but normal scan progress keeps
// the cursor usable. Object identity is independent of sort-sensitive names.
func (h *s3GatewayHandler) indexedCategories(c fiber.Ctx, owner categoryOwner, kind, q string) error {
	ctx, cancel := context.WithTimeout(c.Context(), 5*time.Second)
	defer cancel()
	tx, err := h.app.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		return err
	}
	defer tx.Rollback()
	rows, err := tx.QueryContext(ctx, `SELECT src.id,src.display_name,src.account_email,src.slug,src.category_epoch,
 COALESCE(s.indexed,false),COALESCE(s.partial,false),COALESCE(s.failure,''),s.account_id IS NULL,
 CASE WHEN NOT s.indexed AND s.failure='' THEN
   (SELECT count(*) FROM (SELECT 1 FROM category_files f WHERE f.account_id=src.id LIMIT 1001) sample)
 ELSE 0 END
 FROM (SELECT a.id,a.display_name,a.account_email,p.slug,a.category_epoch `+categorySources+`
 AND w.id=$1 AND EXISTS(SELECT FROM organization_members m WHERE m.organization_id=w.organization_id AND m.user_id=$2)
 AND ($3::text[] IS NULL OR a.id::text=ANY($3))
 AND ($4::text[] IS NULL OR p.slug=ANY($4))) src
 LEFT JOIN category_scans s ON s.account_id=src.id ORDER BY src.id`,
		owner.workspace, owner.user, categoryFilter(c.Query("accounts")), categoryFilter(c.Query("providers")))
	if err != nil {
		return err
	}
	defer rows.Close()
	var accounts []accountWithProvider
	var epochs []uuid.UUID
	ids := []string{}
	byID := map[uuid.UUID]accountWithProvider{}
	failed := []driveFailure{}
	indexed := 0
	pending := []categoryProgress{}
	partial := false
	for rows.Next() {
		var a accountWithProvider
		var epoch uuid.UUID
		var ready, incomplete bool
		var reason string
		var queued bool
		var files int
		if err := rows.Scan(&a.ID, &a.DisplayName, &a.AccountEmail, &a.Provider.Slug, &epoch, &ready, &incomplete, &reason, &queued, &files); err != nil {
			return err
		}
		if ready {
			indexed++
		} else if reason == "" {
			pending = append(pending, categoryProgress{AccountID: a.ID.String(), AccountName: accountLabel(a.StorageAccount), ProviderSlug: a.Provider.Slug, Queued: queued, Files: min(files, 1000), More: files > 1000})
		}
		partial = partial || incomplete || reason != ""
		if reason != "" {
			failed = append(failed, driveFailure{a.ID.String(), accountLabel(a.StorageAccount), a.Provider.Slug, reason})
		}
		accounts = append(accounts, a)
		epochs = append(epochs, epoch)
		ids = append(ids, a.ID.String())
		byID[a.ID] = a
	}
	if err := rows.Err(); err != nil {
		return err
	}
	scope := categoryScope(c, owner.workspace, accounts, 0, epochs...)
	var pos categoryPosition
	if key := c.Query("cursor"); key != "" {
		var ok bool
		pos, ok = h.categories.load(key, scope)
		if !ok {
			return apperr.New(apperr.KindBadRequest, "Invalid or expired cursor")
		}
	}
	kinds := categoryGroups[kind]
	if len(kinds) == 0 {
		kinds = []string{kind}
	}
	rows, err = tx.QueryContext(ctx, `SELECT account_id,object_key,category,entry FROM category_files
 WHERE account_id=ANY($1::uuid[]) AND category=ANY($2::text[])
 AND (account_id,object_key)>($3,$4) AND ($5::text='' OR strpos(search_name,$5)>0)
 ORDER BY account_id,object_key LIMIT 101`, ids, kinds, pos.lastAccount, pos.lastKey, q)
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
		var category string
		if err := rows.Scan(&pos.lastAccount, &pos.lastKey, &category, &raw); err != nil {
			return err
		}
		var f DriveEntry
		if err := json.Unmarshal(raw, &f); err != nil {
			return err
		}
		a := byID[pos.lastAccount]
		f.AccountID, f.AccountName, f.ProviderSlug = a.ID.String(), accountLabel(a.StorageAccount), a.Provider.Slug
		data = append(data, categoryEntry{f, f.Prefix, category})
	}
	if err := rows.Close(); err != nil {
		return err
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}

	c.Set("Cache-Control", "private, no-store")
	return dtos.List(c, data, dtos.Metadata{"next_cursor": next, "partial": partial, "retryable": false, "failed_accounts": failed,
		"indexing": len(pending) > 0, "indexing_accounts": pending, "indexed_accounts": indexed, "total_accounts": len(accounts)})
}
