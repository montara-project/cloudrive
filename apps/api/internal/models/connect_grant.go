package models

import "github.com/google/uuid"

// ConnectGrant is a user's consent for a connected app to use one storage
// account. The app trades its one-time code for a bucket and a key.
type ConnectGrant struct {
	ClientID         string    `db:"client_id"`
	RedirectURI      string    `db:"redirect_uri"`
	CodeChallenge    string    `db:"code_challenge"`
	UserID           uuid.UUID `db:"user_id"`
	WorkspaceID      uuid.UUID `db:"workspace_id"`
	StorageAccountID uuid.UUID `db:"storage_account_id"`
}
