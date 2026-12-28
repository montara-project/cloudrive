package repositories

import (
	"context"

	"cloudrive/api/internal/models"
	"github.com/google/uuid"
)

type DriveAccount struct {
	models.StorageAccount
	Provider models.Provider
}

// DriveAccounts checks account and catalog availability in one snapshot,
// including for direct writes. Only fetch fields needed by the connector.
func (r *StorageAccountRepository) DriveAccounts(ctx context.Context, ws uuid.UUID, id *uuid.UUID) ([]DriveAccount, error) {
	query := `
 SELECT a.id, a.display_name, a.account_email, COALESCE(a.settings, '{}'), p.slug, p.protocol
   FROM storage_accounts a JOIN providers p ON p.id = a.provider_id
  WHERE a.workspace_id = $1 AND a.status = 'active' AND a.deleted_at IS NULL
    AND p.is_active AND p.deleted_at IS NULL`
	args := []any{ws}
	if id != nil {
		query += " AND a.id = $2"
		args = append(args, *id)
	}
	rows, err := r.queryContext(ctx, query+" ORDER BY a.id", args...)
	if err != nil {
		return nil, err
	}
	return collectRows(rows, func(row rowScanner) (DriveAccount, error) {
		var a DriveAccount
		var settings []byte
		err := row.Scan(&a.ID, &a.DisplayName, &a.AccountEmail, &settings, &a.Provider.Slug, &a.Provider.Protocol)
		a.Settings = settings
		return a, err
	})
}
