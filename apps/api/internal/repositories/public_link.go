package repositories

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"time"

	"cloudrive/api/internal/models"
	"github.com/google/uuid"
)

type PublicLinks struct{ DB *sql.DB }

func (r PublicLinks) Create(ctx context.Context, l models.PublicLink, token string) error {
	digest := sha256.Sum256([]byte(token))
	_, err := r.DB.ExecContext(ctx, `INSERT INTO public_links
		(id,workspace_id,account_id,file_id,file_name,token_hash,created_at,expires_at,password_hash,max_downloads)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULLIF($9,''),$10)`, l.ID, l.WorkspaceID, l.AccountID, l.FileID, l.FileName, digest[:], l.CreatedAt, l.ExpiresAt, l.PasswordHash, l.MaxDownloads)
	return err
}

// Check the entire tenant chain, including soft deletions and provider status.
const activeGoogleAccounts = `
		FROM storage_accounts a
		JOIN providers p ON p.id=a.provider_id
		JOIN workspaces w ON w.id=a.workspace_id AND w.organization_id=a.organization_id
		JOIN organizations o ON o.id=w.organization_id
		WHERE a.status='active' AND a.deleted_at IS NULL
		AND p.slug='google_drive' AND p.protocol='oauth2_cloud' AND p.is_active AND p.deleted_at IS NULL
		AND w.deleted_at IS NULL AND o.deleted_at IS NULL`

func (r PublicLinks) Account(ctx context.Context, ws, id uuid.UUID) (models.StorageAccount, error) {
	var settings []byte
	err := r.DB.QueryRowContext(ctx, `SELECT a.settings`+activeGoogleAccounts+`
		AND w.id=$1 AND a.id=$2`, ws, id).Scan(&settings)
	return models.StorageAccount{ID: id, Settings: settings}, err
}

// Resolve the current root and link in a single database snapshot.
func (r PublicLinks) Find(ctx context.Context, token string) (models.PublicLink, models.StorageAccount, error) {
	digest := sha256.Sum256([]byte(token))
	var l models.PublicLink
	var settings []byte
	err := r.DB.QueryRowContext(ctx, `SELECT l.id,l.workspace_id,l.account_id,l.file_id,COALESCE(l.password_hash,''),l.max_downloads,l.download_count,a.settings
		FROM public_links l JOIN (SELECT a.id,a.workspace_id,a.settings`+activeGoogleAccounts+`) a
		ON l.account_id=a.id AND l.workspace_id=a.workspace_id
		WHERE l.token_hash=$1 AND l.revoked_at IS NULL AND l.expires_at>$2`, digest[:], time.Now().UTC()).Scan(&l.ID, &l.WorkspaceID, &l.AccountID, &l.FileID, &l.PasswordHash, &l.MaxDownloads, &l.DownloadCount, &settings)
	return l, models.StorageAccount{ID: l.AccountID, Settings: settings}, err
}

func (r PublicLinks) List(ctx context.Context, ws uuid.UUID) ([]models.PublicLink, error) {
	rows, err := r.DB.QueryContext(ctx, `SELECT id,account_id,file_name,created_at,expires_at,password_hash IS NOT NULL,max_downloads,download_count FROM public_links
		WHERE workspace_id=$1 AND revoked_at IS NULL AND expires_at>$2 ORDER BY created_at DESC`, ws, time.Now().UTC())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	links := []models.PublicLink{}
	for rows.Next() {
		var l models.PublicLink
		if err := rows.Scan(&l.ID, &l.AccountID, &l.FileName, &l.CreatedAt, &l.ExpiresAt, &l.HasPassword, &l.MaxDownloads, &l.DownloadCount); err != nil {
			return nil, err
		}
		links = append(links, l)
	}
	return links, rows.Err()
}

// CountDownload takes one download in a single statement, so parallel requests
// cannot pass the limit. It returns false once none is left.
func (r PublicLinks) CountDownload(ctx context.Context, id uuid.UUID) (bool, error) {
	res, err := r.DB.ExecContext(ctx, `UPDATE public_links SET download_count=download_count+1
		WHERE id=$1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>clock_timestamp()) AND (max_downloads IS NULL OR download_count<max_downloads)`, id)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n == 1, err
}

func (r PublicLinks) Revoke(ctx context.Context, ws, id uuid.UUID) error {
	_, err := r.DB.ExecContext(ctx, `UPDATE public_links SET revoked_at=$1 WHERE workspace_id=$2 AND id=$3 AND revoked_at IS NULL`, time.Now().UTC(), ws, id)
	return err
}
