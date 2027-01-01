package models

import (
	"time"

	"github.com/google/uuid"
)

// Collection is a named group of files from any account in one workspace.
type Collection struct {
	ID        uuid.UUID `json:"id"`
	Name      string    `json:"name"`
	ItemCount int       `json:"item_count"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// CollectionItem points at one file or folder. Name, type and size are a
// snapshot from when it was added.
type CollectionItem struct {
	ID           uuid.UUID `json:"id"`
	AccountID    uuid.UUID `json:"account_id"`
	AccountName  string    `json:"account_name"`
	ProviderSlug string    `json:"provider_slug"`
	FileID       string    `json:"file_id"`
	Key          string    `json:"key"`
	Name         string    `json:"name"`
	MimeType     string    `json:"mime_type"`
	SizeBytes    *int64    `json:"size_bytes"`
	IsFolder     bool      `json:"is_folder"`
	CreatedAt    time.Time `json:"created_at"`
}
