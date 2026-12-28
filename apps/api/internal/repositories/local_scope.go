package repositories

import (
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/secretbox"
	"context"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"strings"
)

// Serialize Local assignments across tenants and API instances. The caller
// holds this transaction lock through the vault write and commit.
func (r *StorageAccountRepository) reserveLocal(ctx context.Context, id uuid.UUID, raw []byte, box *secretbox.SecretBox) error {
	var local bool
	if err := r.queryRowContext(ctx, `SELECT p.protocol='local' FROM storage_accounts a JOIN providers p ON a.provider_id=p.id WHERE a.id=$1`, id).Scan(&local); err != nil || !local {
		return err
	}
	if raw == nil {
		var err error
		raw, err = r.Credentials(ctx, id)
		if err != nil {
			return err
		}
	}
	var next struct{ Subfolder string }
	if json.Unmarshal(raw, &next) != nil || next.Subfolder == "" {
		return apperr.New(apperr.KindBadRequest, "Invalid Local folder")
	}
	if _, err := r.execContext(ctx, "SELECT pg_advisory_xact_lock(61200313)"); err != nil {
		return err
	}
	rows, err := r.queryContext(ctx, `SELECT s.credentials_encrypted FROM storage_accounts a JOIN providers p ON p.id=a.provider_id LEFT JOIN storage_account_secrets s ON s.storage_account_id=a.id WHERE p.protocol='local' AND a.id<>$1 AND a.deleted_at IS NULL`, id)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var enc string
		if err := rows.Scan(&enc); err != nil {
			return err
		}
		data, err := box.Decrypt(enc)
		var other struct{ Subfolder string }
		if err != nil || json.Unmarshal(data, &other) != nil || other.Subfolder == "" {
			return errors.New("cannot verify Local folder assignments")
		}
		a, b := next.Subfolder+"/", other.Subfolder+"/"
		if strings.HasPrefix(a, b) || strings.HasPrefix(b, a) {
			return apperr.New(apperr.KindConflict, "Choose a separate Local subfolder. This path overlaps another account.")
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	_, err = r.execContext(ctx, "UPDATE storage_accounts SET external_account_id=$2 WHERE id=$1 AND external_account_id<>$2", id, next.Subfolder)
	return translateDuplicate(err, "Local folder already assigned")
}
