package handlers

import (
	"context"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func accountLabel(a models.StorageAccount) string {
	if a.AccountEmail != nil && *a.AccountEmail != "" {
		return *a.AccountEmail
	}
	return a.DisplayName
}

func googleAvailable(ws uuid.UUID, a models.StorageAccount, p models.Provider) bool {
	return a.WorkspaceID == ws && a.DeletedAt == nil && a.Status == "active" && p.IsActive && p.DeletedAt == nil && p.Slug == "google_drive"
}

func (h *s3GatewayHandler) googleAccount(ctx context.Context, ws, id uuid.UUID) (models.StorageAccount, connectors.Connector, error) {
	a, p, err := h.app.Repositories.StorageAccount.GetWithProvider(ctx, id)
	if err != nil {
		return a, nil, err
	}
	if !googleAvailable(ws, a, p) {
		return a, nil, apperr.ErrNotFound
	}
	conn, err := ConnectorRegistry(h.app).For(ctx, connectors.AccountInput{ID: id, Settings: a.Settings}, p.Protocol, p.Slug)
	if err != nil {
		return a, nil, driveError(err)
	}
	return a, conn, nil
}

// Drive has already authorized metadata access for this workspace.
func (h *s3GatewayHandler) driveMetadata(c fiber.Ctx, ws uuid.UUID) error {
	id, err := uuid.Parse(c.Query("account"))
	if err != nil {
		return apperr.New(apperr.KindBadRequest, "Invalid account id")
	}
	ctx, cancel := context.WithTimeout(c.Context(), 20*time.Second)
	defer cancel()
	a, conn, err := h.googleAccount(ctx, ws, id)
	if err != nil {
		return err
	}
	lister, ok := conn.(connectors.MetadataLister)
	if !ok {
		return driveError(connectors.ErrNotSupported)
	}
	page, err := lister.Metadata(ctx, c.Query("view"), c.Query("term"), c.Query("token"))
	if err != nil {
		return driveError(err)
	}
	entries := make([]DriveEntry, 0, len(page.Items))
	for _, f := range page.Items {
		kind := "file"
		if f.Folder {
			kind = "folder"
		}
		entries = append(entries, DriveEntry{ID: f.ID, Name: f.Name, Prefix: f.Prefix, Unlinked: f.Unlinked, Type: kind, ContentType: f.ContentType, Size: f.Size, LastModified: f.LastModified, AccountID: id.String(), AccountName: accountLabel(a), ProviderSlug: "google_drive"})
	}
	return dtos.List(c, entries, dtos.Metadata{"next_token": page.Next, "partial": page.Partial})
}

// DriveEntry is one folder or file at a prefix inside a provider account's
// drive, the shape the My Drive browser renders per row.
type DriveEntry struct {
	ID           string    `json:"id"`
	Prefix       string    `json:"prefix,omitempty"`
	Unlinked     bool      `json:"unlinked,omitempty"`
	Name         string    `json:"name"`
	Type         string    `json:"type"` // "folder" | "file"
	Size         int64     `json:"size"`
	ContentType  string    `json:"content_type,omitempty"`
	LastModified time.Time `json:"last_modified"`
	AccountID    string    `json:"account_id"`
	AccountName  string    `json:"account_name"`
	ProviderSlug string    `json:"provider_slug,omitempty"`
}
