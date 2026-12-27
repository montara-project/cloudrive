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
}
