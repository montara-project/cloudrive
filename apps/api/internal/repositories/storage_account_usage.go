package repositories

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"cloudrive/api/internal/models"
	"github.com/google/uuid"
)

// UpsertUsage locks only during persistence. If the source changed while
// the provider was responding, the old revision can no longer write.
func (r *StorageAccountRepository) UpsertUsage(ctx context.Context, a models.StorageAccount, u models.StorageAccountUsage) error {
	_, err := r.execContext(ctx, `
		INSERT INTO storage_account_usage(storage_account_id,used_bytes,total_bytes,partial,quota_group)
		SELECT id,$3,$4,$5,$6 FROM storage_accounts
		WHERE id=$1 AND updated_at=$2 AND deleted_at IS NULL FOR SHARE
		ON CONFLICT(storage_account_id) DO UPDATE SET
		used_bytes=EXCLUDED.used_bytes,total_bytes=EXCLUDED.total_bytes,
		partial=EXCLUDED.partial,quota_group=EXCLUDED.quota_group,checked_at=EXCLUDED.checked_at
		WHERE storage_account_usage.checked_at <= EXCLUDED.checked_at`,
		a.ID, a.UpdatedAt, u.UsedBytes, u.TotalBytes, u.Partial, u.QuotaGroup)
	return err
}

type StorageAccountFilter struct {
	WorkspaceID           uuid.UUID
	Q, ProviderID, Status string
}

func (f StorageAccountFilter) where() *whereBuilder {
	w := newWhere("a.deleted_at IS NULL")
	w.add("a.workspace_id=$%d", f.WorkspaceID)
	if f.ProviderID != "" {
		w.add("a.provider_id=$%d", f.ProviderID)
	}
	if f.Status != "" {
		w.add("a.status=$%d", f.Status)
	}
	w.search(f.Q, "a.display_name", "a.account_email", "p.name", "p.slug")
	return w
}

const accountsWithProviders = "storage_accounts a JOIN providers p ON p.id=a.provider_id"

func (r *StorageAccountRepository) CountByWorkspaceFiltered(ctx context.Context, f StorageAccountFilter) (int64, error) {
	return r.countRows(ctx, accountsWithProviders, f.where())
}

var accountUsageSort = map[string]string{
	"id": "a.id", "display_name": "a.display_name", "status": "a.status",
	"created_at": "a.created_at", "updated_at": "a.updated_at", "account_email": "a.account_email",
	"provider": "p.name", "used_bytes": "u.used_bytes", "total_bytes": "u.total_bytes",
	"free_bytes": "(u.total_bytes-u.used_bytes)", "checked_at": "u.checked_at",
}

func (r *StorageAccountRepository) ListByWorkspaceFiltered(ctx context.Context, f StorageAccountFilter, p ListParams) ([]models.StorageAccount, error) {
	where, args, limit, offset := f.where().page(p)
	query := fmt.Sprintf(`
		SELECT a.id,a.organization_id,a.workspace_id,a.provider_id,a.owner_user_id,
		       a.display_name,a.account_email,a.external_account_id,COALESCE(a.settings,'{}'::jsonb),
		       a.status,a.last_synced_at,a.deleted_at,a.created_at,a.updated_at,
		       COALESCE(u.used_bytes,0),u.total_bytes,COALESCE(u.partial,false),u.quota_group,u.checked_at
		FROM %s LEFT JOIN storage_account_usage u ON u.storage_account_id=a.id
		WHERE %s ORDER BY %s NULLS LAST,a.id ASC LIMIT $%d OFFSET $%d`,
		accountsWithProviders, where, resolveOrder(p.Sorted, accountUsageSort, "a.created_at DESC"), limit, offset)
	rows, err := r.queryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	return collectRows(rows, func(row rowScanner) (models.StorageAccount, error) {
		var a models.StorageAccount
		var u models.StorageAccountUsage
		var checked *time.Time
		err := row.Scan(&a.ID, &a.OrganizationID, &a.WorkspaceID, &a.ProviderID, &a.OwnerUserID,
			&a.DisplayName, &a.AccountEmail, &a.ExternalAccountID, &a.Settings,
			&a.Status, &a.LastSyncedAt, &a.DeletedAt, &a.CreatedAt, &a.UpdatedAt,
			&u.UsedBytes, &u.TotalBytes, &u.Partial, &u.QuotaGroup, &checked)
		if checked != nil {
			u.CheckedAt = *checked
			a.Usage = &u
		}
		return a, err
	})
}

// A single statement keeps all counts and totals on the same DB snapshot.
// The newest measurement represents a shared filesystem, even if its
// accounts were checked at different times.
func (r *StorageAccountRepository) SummaryByWorkspace(ctx context.Context, ws uuid.UUID) (models.StorageSummary, error) {
	var s models.StorageSummary
	var statuses, providers []byte
	err := r.queryRowContext(ctx, `
		WITH live AS (
		  SELECT a.id,a.status,a.provider_id,u.used_bytes,u.total_bytes,u.partial,u.quota_group,u.checked_at
		  FROM storage_accounts a LEFT JOIN storage_account_usage u ON u.storage_account_id=a.id
		  WHERE a.workspace_id=$1 AND a.deleted_at IS NULL
		), pools AS (
		  SELECT DISTINCT ON (COALESCE(quota_group,id::text)) used_bytes,total_bytes
		  FROM live WHERE total_bytes IS NOT NULL
		  ORDER BY COALESCE(quota_group,id::text),checked_at DESC,id ASC
		)
		SELECT count(*),count(total_bytes),count(used_bytes)-count(total_bytes),
		       COALESCE(sum(used_bytes) FILTER (WHERE total_bytes IS NULL),0),
		       count(*) FILTER (WHERE total_bytes IS NULL AND partial),
		       count(*)-count(checked_at),min(checked_at),
		       (SELECT COALESCE(sum(used_bytes),0) FROM pools),
		       (SELECT COALESCE(sum(total_bytes),0) FROM pools),
		       (SELECT COALESCE(json_object_agg(status,n),'{}')
		        FROM (SELECT status,count(*) n FROM live GROUP BY status) st),
		       (SELECT COALESCE(json_agg(pr ORDER BY provider_id),'[]')
		        FROM (SELECT provider_id,count(*) AS count FROM live GROUP BY provider_id) pr)
		FROM live`, ws).Scan(&s.AccountsTotal, &s.Quota.Accounts, &s.UsedOnly.Accounts,
		&s.UsedOnly.UsedBytes, &s.UsedOnly.PartialAccounts, &s.UnknownAccounts, &s.OldestCheckedAt,
		&s.Quota.UsedBytes, &s.Quota.TotalBytes, &statuses, &providers)
	if err == nil {
		err = json.Unmarshal(statuses, &s.ByStatus)
	}
	if err == nil {
		err = json.Unmarshal(providers, &s.ByProvider)
	}
	return s, err
}
