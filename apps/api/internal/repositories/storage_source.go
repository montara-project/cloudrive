package repositories

import (
	"context"
	"encoding/json"
	"regexp"
	"strings"

	"cloudrive/api/internal/models"
	"github.com/google/uuid"
)

var endpointPattern = regexp.MustCompile(`^[a-zA-Z0-9._:\[\]-]+$`)

// Project only display-safe S3 fields. The keys never leave the vault layer.
func s3Source(raw, settings []byte) *models.S3Source {
	var src models.S3Source
	if json.Unmarshal(raw, &src) != nil || !endpointPattern.MatchString(src.Endpoint) {
		return nil
	}
	src.Endpoint = strings.TrimSuffix(strings.ToLower(src.Endpoint), ".")
	// Same rule as newS3Connector: TLS is on unless the vault or settings opt out.
	var creds struct{ Secure any }
	_ = json.Unmarshal(raw, &creds)
	switch creds.Secure {
	case nil, true, "true", "1":
	default:
		src.Insecure = true
	}
	var opts struct {
		Bucket, Region string
		Secure         *bool
		Root           string `json:"root_prefix"`
	}
	if len(settings) > 0 && json.Unmarshal(settings, &opts) != nil {
		return nil
	}
	if opts.Secure != nil {
		src.Insecure = !*opts.Secure
	}
	if opts.Bucket != "" {
		src.Bucket = opts.Bucket
	}
	if opts.Region != "" {
		src.Region = opts.Region
	}
	src.Root = opts.Root
	return &src
}

// folderSource drops the username and password while decoding.
func folderSource(raw, settings []byte) *models.FolderSource {
	var src models.FolderSource
	if json.Unmarshal(raw, &src) != nil {
		return nil
	}
	var opts struct{ Share string }
	if json.Unmarshal(settings, &opts) == nil && opts.Share != "" {
		src.Share = opts.Share
	}
	return &src
}

// DescribeSources fills the display-safe connection fields of each account.
func (r *StorageAccountRepository) DescribeSources(ctx context.Context, accounts []models.StorageAccount) error {
	if len(accounts) == 0 {
		return nil
	}
	ids := make([]string, 0, len(accounts))
	byID := map[uuid.UUID]*models.StorageAccount{}
	for i := range accounts {
		ids = append(ids, accounts[i].ID.String())
		byID[accounts[i].ID] = &accounts[i]
	}
	rows, err := r.queryContext(ctx, `SELECT a.id,p.protocol,s.credentials_encrypted FROM storage_accounts a JOIN providers p ON p.id=a.provider_id JOIN storage_account_secrets s ON s.storage_account_id=a.id WHERE p.protocol IN ('s3_compatible','smb','local') AND a.id=ANY($1::uuid[]) AND a.deleted_at IS NULL`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id uuid.UUID
		var protocol, sealed string
		if err = rows.Scan(&id, &protocol, &sealed); err != nil {
			return err
		}
		box, e := r.box()
		if e != nil {
			return e
		}
		raw, e := box.Decrypt(sealed)
		if e != nil {
			continue
		}
		if a := byID[id]; protocol == "s3_compatible" {
			a.Source = s3Source(raw, a.Settings)
		} else {
			a.FolderSource = folderSource(raw, a.Settings)
		}
	}
	return rows.Err()
}

// DuplicateSource never scans another organization's vault rows.
func (r *StorageAccountRepository) DuplicateSource(ctx context.Context, a models.StorageAccount, protocol string, raw []byte) (string, error) {
	var candidate *models.S3Source
	if protocol == "s3_compatible" {
		candidate = s3Source(raw, a.Settings)
		if candidate == nil {
			return "", nil
		}
	}
	rows, err := r.queryContext(ctx, `SELECT a.display_name,a.settings,s.credentials_encrypted
 FROM storage_accounts a LEFT JOIN storage_account_secrets s ON s.storage_account_id=a.id AND $5
 WHERE a.organization_id=$1 AND a.provider_id=$2 AND a.id<>$3 AND a.deleted_at IS NULL
 AND ($5 OR a.external_account_id=$4) ORDER BY a.created_at`, a.OrganizationID, a.ProviderID, a.ID, a.ExternalAccountID, candidate != nil)
	if err != nil {
		return "", err
	}
	defer rows.Close()
	for rows.Next() {
		var name string
		var settings []byte
		var sealed *string
		if err = rows.Scan(&name, &settings, &sealed); err != nil {
			return "", err
		}
		if candidate == nil {
			return name, nil
		}
		if sealed == nil {
			continue
		}
		box, e := r.box()
		if e != nil {
			return "", e
		}
		data, e := box.Decrypt(*sealed)
		if e != nil {
			return "", e
		}
		other := s3Source(data, settings)
		if other != nil && other.Endpoint == candidate.Endpoint && other.Bucket == candidate.Bucket && other.Root == candidate.Root {
			return name, nil
		}
	}
	return "", rows.Err()
}
