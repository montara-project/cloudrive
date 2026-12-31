package models

import (
	"time"

	"github.com/google/uuid"
)

type PublicLink struct {
	ID          uuid.UUID `json:"id"`
	WorkspaceID uuid.UUID `json:"-"`
	AccountID   uuid.UUID `json:"account_id"`
	FileID      string    `json:"-"`
	FileName    string    `json:"file_name"`
	CreatedAt   time.Time `json:"created_at"`
	ExpiresAt   time.Time `json:"expires_at"`
	// PasswordHash is empty for a link without a password.
	PasswordHash  string `json:"-"`
	HasPassword   bool   `json:"has_password"`
	MaxDownloads  *int   `json:"max_downloads"`
	DownloadCount int    `json:"download_count"`
}
