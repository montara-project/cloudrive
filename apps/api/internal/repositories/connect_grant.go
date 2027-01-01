package repositories

import (
	"context"
	"crypto/sha256"

	"cloudrive/api/internal/models"
)

// ConnectGrantRepository owns the one-time codes of the connect flow. Only
// the hash of a code is stored.
type ConnectGrantRepository struct {
	BaseRepository
}

// Create stores a grant for five minutes and drops the expired ones.
func (r *ConnectGrantRepository) Create(ctx context.Context, g models.ConnectGrant, code string) error {
	if _, err := r.execContext(ctx, `DELETE FROM connect_grants WHERE expires_at <= now()`); err != nil {
		return err
	}
	digest := sha256.Sum256([]byte(code))
	_, err := r.execContext(ctx, `
		INSERT INTO connect_grants
			(code_hash, client_id, redirect_uri, code_challenge, user_id, workspace_id, storage_account_id, expires_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, now() + interval '5 minutes')`,
		digest[:], g.ClientID, g.RedirectURI, g.CodeChallenge, g.UserID, g.WorkspaceID, g.StorageAccountID,
	)
	return translateForeignKey(err, "the workspace or storage account no longer exists")
}

// Take returns the grant behind a code and deletes it, so a code works once.
func (r *ConnectGrantRepository) Take(ctx context.Context, code string) (models.ConnectGrant, error) {
	digest := sha256.Sum256([]byte(code))
	var g models.ConnectGrant
	err := r.queryRowContext(ctx, `
		DELETE FROM connect_grants
		WHERE code_hash = $1 AND expires_at > now()
		RETURNING client_id, redirect_uri, code_challenge, user_id, workspace_id, storage_account_id`,
		digest[:],
	).Scan(&g.ClientID, &g.RedirectURI, &g.CodeChallenge, &g.UserID, &g.WorkspaceID, &g.StorageAccountID)
	return g, translateNotFound("connect_grants", err)
}
