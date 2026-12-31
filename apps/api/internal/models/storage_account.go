package models

import (
	"encoding/json"
	"time"

	"github.com/google/uuid"
)

// StorageAccount is one connected provider account inside a workspace — a
// single provider (e.g. Google) may appear several times with different
// accounts. Credentials never live on this struct: they are encrypted into
// storage_account_secrets and only decrypted on demand by the repository.
type StorageAccount struct {
	Usage             *StorageAccountUsage `json:"usage,omitempty"`
	Source            *S3Source            `json:"source,omitempty"`
	FolderSource      *FolderSource        `json:"folder_source,omitempty"`
	ID                uuid.UUID            `db:"id" json:"id"`
	OrganizationID    uuid.UUID            `db:"organization_id" json:"organization_id"`
	WorkspaceID       uuid.UUID            `db:"workspace_id" json:"workspace_id"`
	ProviderID        uuid.UUID            `db:"provider_id" json:"provider_id"`
	OwnerUserID       uuid.UUID            `db:"owner_user_id" json:"owner_user_id"`
	DisplayName       string               `db:"display_name" json:"display_name"`
	AccountEmail      *string              `db:"account_email" json:"account_email,omitempty"`
	ExternalAccountID string               `db:"external_account_id" json:"external_account_id"`
	Settings          json.RawMessage      `db:"settings" json:"settings,omitempty"`
	Status            string               `db:"status" json:"status"`
	LastSyncedAt      *time.Time           `db:"last_synced_at" json:"last_synced_at,omitempty"`
	DeletedAt         *time.Time           `db:"deleted_at" json:"deleted_at,omitempty"`
	CreatedAt         time.Time            `db:"created_at" json:"created_at"`
	UpdatedAt         time.Time            `db:"updated_at" json:"updated_at"`
}

type S3Source struct {
	Endpoint string `json:"endpoint"`
	Bucket   string `json:"bucket"`
	Region   string `json:"region"`
	Insecure bool   `json:"insecure,omitempty"` // plain HTTP
	Root     string `json:"-"`
}

// FolderSource holds the display-safe connection fields of an SMB or local
// account. The username and password stay in the vault.
type FolderSource struct {
	Host      string `json:"host,omitempty"`
	Share     string `json:"share,omitempty"`
	Port      string `json:"port,omitempty"`
	Domain    string `json:"domain,omitempty"`
	Subfolder string `json:"subfolder,omitempty"`
}

type StorageAccountUsage struct {
	UsedBytes  int64     `json:"used_bytes"`
	TotalBytes *int64    `json:"total_bytes"`
	Partial    bool      `json:"partial"`
	QuotaGroup *string   `json:"quota_group,omitempty"`
	CheckedAt  time.Time `json:"checked_at"`
}

type StorageProviderCount struct {
	ProviderID uuid.UUID `json:"provider_id"`
	Count      int64     `json:"count"`
}

type StorageSummary struct {
	AccountsTotal int64                  `json:"accounts_total"`
	ByStatus      map[string]int64       `json:"by_status"`
	ByProvider    []StorageProviderCount `json:"by_provider"`
	Quota         struct {
		Accounts   int64 `json:"accounts"`
		UsedBytes  int64 `json:"used_bytes"`
		TotalBytes int64 `json:"total_bytes"`
	} `json:"quota"`
	UsedOnly struct {
		Accounts        int64 `json:"accounts"`
		UsedBytes       int64 `json:"used_bytes"`
		PartialAccounts int64 `json:"partial_accounts"`
	} `json:"used_only"`
	UnknownAccounts int64      `json:"unknown_accounts"`
	OldestCheckedAt *time.Time `json:"oldest_checked_at"`
}
