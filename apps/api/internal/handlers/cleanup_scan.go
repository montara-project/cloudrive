package handlers

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"
	"sync"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const (
	cleanupBudget = 20 * time.Second // no new page starts after this
	cleanupPage   = 15 * time.Second
)

func cleanupText(s string) string { return strings.ReplaceAll(s, "\x00", "") }

func cleanupScans(ctx context.Context, db categoryQueryer, ws uuid.UUID) ([]cleanupScanView, error) {
	rows, err := db.QueryContext(ctx, `SELECT a.id,COALESCE(NULLIF(a.account_email,''),a.display_name),p.slug,
 CASE WHEN p.slug<>'google_drive' THEN CASE WHEN c.indexed THEN 'complete' WHEN c.failure<>'' THEN 'failed' WHEN c.account_id IS NULL THEN 'never' ELSE 'scanning' END
 WHEN s.account_id IS NULL THEN 'never' WHEN s.failure<>'' THEN 'failed' WHEN s.running THEN 'scanning' ELSE 'complete' END,
 CASE WHEN p.slug='google_drive' THEN COALESCE(s.files,0) ELSE COALESCE(c.file_count,0) END,
 CASE WHEN p.slug='google_drive' THEN COALESCE(s.failure,'') ELSE COALESCE(c.failure,'') END,
 CASE WHEN p.slug='google_drive' THEN COALESCE(s.partial,false) ELSE COALESCE(c.partial,false) END,
 s.started_at,CASE WHEN p.slug='google_drive' THEN s.finished_at WHEN c.indexed THEN c.updated_at END
 FROM storage_accounts a JOIN providers p ON p.id=a.provider_id
 LEFT JOIN cleanup_scans s ON s.account_id=a.id AND s.epoch=a.category_epoch AND p.slug='google_drive'
 LEFT JOIN category_scans c ON c.account_id=a.id
 WHERE a.workspace_id=$1 AND `+activeCategoryAccount+` ORDER BY a.id`, ws)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []cleanupScanView{}
	for rows.Next() {
		var s cleanupScanView
		if err := rows.Scan(&s.AccountID, &s.AccountName, &s.ProviderSlug, &s.State, &s.Files, &s.Failure, &s.Partial, &s.StartedAt, &s.FinishedAt); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

// cleanupComplete reports whether every listed account was fully scanned.
func cleanupComplete(scans []cleanupScanView, account uuid.NullUUID) bool {
	for _, s := range scans {
		if (!account.Valid || account.UUID == s.AccountID) && (s.State != "complete" || s.Partial) {
			return false
		}
	}
	return true
}

func (h *s3GatewayHandler) cleanupScan(c fiber.Ctx) error {
	o, err := h.cleanupAccess(c)
	if err != nil {
		return err
	}
	var body struct {
		Start    bool        `json:"start"`
		Accounts []uuid.UUID `json:"account_ids"`
	}
	if len(c.Body()) > 64<<10 || c.Bind().Body(&body) != nil {
		return apperr.New(apperr.KindBadRequest, "Invalid scan request")
	}
	ctx, cancel := context.WithTimeout(c.Context(), cleanupBudget+cleanupPage+5*time.Second)
	defer cancel()
	google, err := h.app.Repositories.StorageAccount.DriveAccounts(ctx, o.ws, nil)
	if err != nil {
		return err
	}
	google = slices.DeleteFunc(google, func(a accountWithProvider) bool {
		return a.Provider.Slug != "google_drive" || len(body.Accounts) > 0 && !slices.Contains(body.Accounts, a.ID)
	})
	if body.Start {
		for _, a := range google {
			if err := h.startCleanup(ctx, o.ws, a.ID); err != nil {
				return err
			}
		}
	}
	until := time.Now().Add(cleanupBudget)
	var wg sync.WaitGroup
	slots := make(chan struct{}, 4)
	errs := make([]error, len(google))
	for i, a := range google {
		wg.Go(func() {
			slots <- struct{}{}
			defer func() { <-slots }()
			for time.Now().Before(until) && errs[i] == nil {
				var more bool
				if more, errs[i] = h.advanceCleanup(ctx, o, a); !more {
					return
				}
			}
		})
	}
	wg.Wait()
	if err := errors.Join(errs...); err != nil {
		return err
	}
	scans, err := cleanupScans(ctx, h.app.DB, o.ws)
	if err != nil {
		return err
	}
	scans = slices.DeleteFunc(scans, func(s cleanupScanView) bool {
		return !slices.ContainsFunc(google, func(a accountWithProvider) bool { return a.ID == s.AccountID })
	})
	done := !slices.ContainsFunc(scans, func(s cleanupScanView) bool { return s.State == "scanning" })
	return dtos.OK(c, fiber.Map{"done": done, "accounts": scans})
}

// startCleanup keeps the rows of a finished scan visible until the new one
// replaces them, but drops rows from an older account configuration.
func (h *s3GatewayHandler) startCleanup(ctx context.Context, ws, account uuid.UUID) error {
	tx, err := h.app.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var epoch uuid.UUID
	err = tx.QueryRowContext(ctx, `SELECT a.category_epoch FROM storage_accounts a JOIN providers p ON p.id=a.provider_id
 WHERE a.id=$1 AND a.workspace_id=$2 AND `+activeCategoryAccount+` FOR SHARE OF a`, account, ws).Scan(&epoch)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "DELETE FROM cleanup_scans WHERE account_id=$1 AND epoch<>$2", account, epoch); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO cleanup_scans AS s(account_id,epoch,generation) VALUES($1,$2,gen_random_uuid())
 ON CONFLICT(account_id) DO UPDATE SET revision=s.revision+1,next_at=now(),failure='',running=true,
 generation=CASE WHEN s.running THEN s.generation ELSE excluded.generation END,
 page_token=CASE WHEN s.running THEN s.page_token ELSE '' END,
 partial=s.running AND s.partial,files=CASE WHEN s.running THEN s.files ELSE 0 END,
 started_at=CASE WHEN s.running THEN s.started_at ELSE now() END
 WHERE NOT s.running OR s.failure<>''`, account, epoch); err != nil {
		return err
	}
	return tx.Commit()
}

// advanceCleanup reads one page outside any transaction and stores it only if
// no other request moved the scan meanwhile.
func (h *s3GatewayHandler) advanceCleanup(ctx context.Context, o cleanupOwner, a accountWithProvider) (bool, error) {
	var epoch, generation uuid.UUID
	var revision int64
	var token string
	err := h.app.DB.QueryRowContext(ctx, `SELECT s.epoch,s.generation,s.revision,s.page_token FROM cleanup_scans s JOIN storage_accounts a ON a.id=s.account_id AND a.category_epoch=s.epoch
 WHERE s.account_id=$1 AND a.workspace_id=$2 AND s.running AND s.next_at<=now()`, a.ID, o.ws).Scan(&epoch, &generation, &revision, &token)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	var page connectors.CleanupPage
	src, readErr := h.cleanupSource(ctx, o.ws, a.ID)
	if readErr == nil {
		read, cancel := context.WithTimeout(ctx, cleanupPage)
		page, readErr = src.CleanupPage(read, token)
		cancel()
	}
	// The client went away. That says nothing about the account.
	if err := ctx.Err(); err != nil {
		return false, err
	}
	// A long scan must stop when the user loses access.
	if err := h.cleanupAuthorize(ctx, o); err != nil {
		return false, err
	}
	tx, err := h.app.DB.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	var current uuid.UUID
	err = tx.QueryRowContext(ctx, `SELECT a.category_epoch FROM storage_accounts a JOIN providers p ON p.id=a.provider_id WHERE a.id=$1 AND `+activeCategoryAccount+` FOR SHARE OF a`, a.ID).Scan(&current)
	if errors.Is(err, sql.ErrNoRows) || err == nil && current != epoch {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	step := func(set string, args ...any) (bool, error) {
		res, err := tx.ExecContext(ctx, "UPDATE cleanup_scans SET revision=revision+1,"+set+" WHERE account_id=$1 AND revision=$2 AND epoch=$3", append([]any{a.ID, revision, epoch}, args...)...)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		return n == 1, err
	}
	if errors.Is(readErr, connectors.ErrCategoryCursor) && token != "" {
		if _, err := step("generation=gen_random_uuid(),page_token='',partial=false,files=0,failure=''"); err != nil {
			return false, err
		}
		return false, tx.Commit()
	}
	if readErr != nil {
		if _, err := step("failure=$4,next_at=now()+interval '30 seconds'", failReason(readErr)); err != nil {
			return false, err
		}
		return false, tx.Commit()
	}
	more := page.Next != ""
	won, err := step(`page_token=$4,running=$5,root_id=$6,partial=partial OR $7,files=files+$8,failure='',next_at=now(),
 finished_at=CASE WHEN $5 THEN finished_at ELSE now() END`, page.Next, more, page.RootID, page.Partial, len(page.Files))
	if err != nil {
		return false, err
	}
	if !won {
		return true, nil
	}
	root := cleanupRoot(a)
	if err := saveCleanupFiles(ctx, tx, a.ID, generation, page.Files, root == ""); err != nil {
		return false, err
	}
	if !more {
		if err := finishCleanup(ctx, tx, a.ID, generation, root != ""); err != nil {
			return false, err
		}
	}
	return more, tx.Commit()
}

// cleanupRoot returns the configured root folder, or "" for a whole drive.
func cleanupRoot(a accountWithProvider) string {
	root, err := connectors.GoogleRoot(a.Settings)
	if err != nil {
		return "invalid"
	}
	if root == "root" {
		return ""
	}
	return root
}

func finishCleanup(ctx context.Context, tx *sql.Tx, account, generation uuid.UUID, restricted bool) error {
	// An incomplete listing proves nothing about files it did not return.
	if _, err := tx.ExecContext(ctx, `DELETE FROM cleanup_items i USING cleanup_scans s
 WHERE i.account_id=$1 AND s.account_id=$1 AND NOT s.partial AND i.generation<>$2`, account, generation); err != nil {
		return err
	}
	if !restricted {
		return nil
	}
	if _, err := tx.ExecContext(ctx, `WITH RECURSIVE below(file_id) AS (
 SELECT i.file_id FROM cleanup_items i JOIN cleanup_scans s USING(account_id) WHERE i.account_id=$1 AND i.parent_id=s.root_id
 UNION SELECT i.file_id FROM below b JOIN cleanup_items i ON i.account_id=$1 AND i.parent_id=b.file_id)
 UPDATE cleanup_items i SET scoped=NOT scoped WHERE account_id=$1 AND scoped<>(file_id IN (SELECT file_id FROM below))`, account); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, "DELETE FROM cleanup_items WHERE account_id=$1 AND NOT scoped", account)
	return err
}
