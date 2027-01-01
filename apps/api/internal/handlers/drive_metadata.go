package handlers

import (
	"context"
	"errors"
	"strings"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func (h *s3GatewayHandler) checkBucketAccount(ctx context.Context, ws, id uuid.UUID, prefix string) error {
	a, p, err := h.app.Repositories.StorageAccount.GetWithProvider(ctx, id)
	if err != nil {
		return err
	}
	if a.WorkspaceID != ws {
		return apperr.New(apperr.KindForbidden, "Storage account belongs to a different workspace")
	}
	if a.DeletedAt != nil || a.Status != "active" || !p.IsActive || p.DeletedAt != nil {
		return apperr.ErrNotFound
	}
	if (p.Protocol == "smb" || p.Protocol == "local") && strings.Contains(prefix, ":") {
		return apperr.New(apperr.KindBadRequest, "This storage account does not allow colons in folder names")
	}
	if prefix == "" || p.Slug != "google_drive" {
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	conn, err := h.driveConnector(ctx, accountWithProvider{StorageAccount: a, Provider: p})
	if err != nil {
		return driveError(err)
	}
	if err = connectors.CheckGoogleFolder(ctx, conn, prefix); err != nil {
		if errors.Is(err, connectors.ErrCollision) {
			return apperr.New(apperr.KindBadRequest, "The Google Drive path has duplicate names or points to a file. Choose a unique folder.")
		}
		return driveError(err)
	}
	return nil
}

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
	accounts, err := h.app.Repositories.StorageAccount.DriveAccounts(ctx, ws, &id)
	if err != nil {
		return models.StorageAccount{}, nil, err
	}
	if len(accounts) != 1 || accounts[0].Provider.Slug != "google_drive" {
		return models.StorageAccount{}, nil, apperr.ErrNotFound
	}
	a := accounts[0].StorageAccount
	conn, err := h.driveConnector(ctx, accounts[0])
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
	meta := dtos.Metadata{"next_token": page.Next, "partial": page.Partial}
	if c.Query("view") == "browse" {
		c.Set("Cache-Control", "private, no-store")
		meta["breadcrumbs"] = page.Breadcrumbs
		meta["file"] = page.File
	}
	entries := metadataEntries(page, a)
	h.markEmpty(ctx, ws, entries)
	return dtos.List(c, entries, meta)
}

func metadataEntries(page connectors.MetadataPage, a models.StorageAccount) []DriveEntry {
	entries := make([]DriveEntry, 0, len(page.Items))
	for _, f := range page.Items {
		kind := "file"
		if f.Folder {
			kind = "folder"
		}
		entries = append(entries, DriveEntry{
			Source: f.Source, DriveID: f.DriveID, ParentID: f.ParentID, NoDownload: f.NoDownload, ReadOnly: f.Unlinked || (f.Source != "" && f.Source != "my_drive"), Owner: f.Owner, Starred: f.Starred, ID: f.ID, Name: f.Name, Prefix: f.Prefix, Unlinked: f.Unlinked,
			Type: kind, ContentType: f.ContentType, Size: f.Size, LastModified: f.LastModified,
			AccountID: a.ID.String(), AccountName: accountLabel(a), ProviderSlug: "google_drive", ancestors: f.Ancestors,
		})
		entries[len(entries)-1].markShortcut(f.Object)
	}
	return entries
}

// DriveEntry is one folder or file at a prefix inside a provider account's
// drive, the shape the My Drive browser renders per row.
type DriveEntry struct {
	EmptySubtree     bool      `json:"empty_subtree,omitempty"`
	Source           string    `json:"source,omitempty"`
	DriveID          string    `json:"drive_id,omitempty"`
	DriveName        string    `json:"drive_name,omitempty"`
	ParentID         string    `json:"parent_id,omitempty"`
	Shortcut         bool      `json:"shortcut,omitempty"`
	ShortcutTargetID string    `json:"shortcut_target_id,omitempty"`
	ReadOnly         bool      `json:"read_only,omitempty"`
	NoDownload       bool      `json:"no_download,omitempty"`
	Owner            string    `json:"owner,omitempty"`
	Starred          bool      `json:"starred,omitempty"`
	ID               string    `json:"id"`
	Prefix           string    `json:"prefix,omitempty"`
	Unlinked         bool      `json:"unlinked,omitempty"`
	Name             string    `json:"name"`
	Type             string    `json:"type"` // "folder" | "file"
	Size             int64     `json:"size"`
	ContentType      string    `json:"content_type,omitempty"`
	LastModified     time.Time `json:"last_modified"`
	MD5              string    `json:"md5,omitempty"` // set by the S3 index only
	AccountID        string    `json:"account_id"`
	AccountName      string    `json:"account_name"`
	ProviderSlug     string    `json:"provider_slug,omitempty"`
	ancestors        []string  // index only, never sent to clients
}

func (e *DriveEntry) markShortcut(obj connectors.Object) {
	if e.ProviderSlug != "google_drive" || obj.ContentType != "application/vnd.google-apps.shortcut" {
		return
	}
	e.Shortcut = true
	e.ShortcutTargetID = obj.ShortcutTarget
	e.ReadOnly = true
	if obj.ShortcutMime == "application/vnd.google-apps.folder" {
		e.Type = "folder"
	}
}
func (h *s3GatewayHandler) DriveStar(c fiber.Ctx) error {
	user, err := currentUser(c)
	if err != nil {
		return err
	}
	ws, err := pathID(c, "wsId", "Invalid workspace id")
	if err != nil {
		return err
	}
	if _, err = h.authorizeWorkspace(c, ws, user); err != nil {
		return err
	}
	id, err := pathID(c, "accountId", "Invalid account id")
	if err != nil {
		return err
	}
	var body struct {
		ID      string `json:"id"`
		Key     string `json:"key"`
		Starred *bool  `json:"starred"`
	}
	if c.Bind().Body(&body) != nil || body.ID == "" || body.Starred == nil || !validDrivePath(body.Key) {
		return driveError(connectors.ErrInvalidPath)
	}
	ctx, cancel := context.WithTimeout(c.Context(), 15*time.Second)
	defer cancel()
	_, conn, err := h.googleAccount(ctx, ws, id)
	if err != nil {
		return err
	}
	setter, ok := conn.(connectors.StarSetter)
	if !ok {
		return driveError(connectors.ErrNotSupported)
	}
	if err := setter.SetStar(ctx, body.Key, body.ID, *body.Starred); err != nil {
		return driveError(err)
	}
	return c.SendStatus(fiber.StatusNoContent)
}

func drivePageEntries(page connectors.ListPage, account models.StorageAccount, provider models.Provider, prefix string) []DriveEntry {
	// Connector keys/prefixes are relative to the account's root prefix.
	displayName := func(raw string) string {
		return strings.TrimSuffix(strings.TrimPrefix(raw, prefix), "/")
	}

	accountName := accountLabel(account)

	entries := make([]DriveEntry, 0, len(page.CommonPrefixes)+len(page.Objects))
	for i, folder := range page.CommonPrefixes {
		name := displayName(folder)
		if name == "" {
			continue
		}
		var info connectors.Object
		if i < len(page.FolderObjects) {
			info = page.FolderObjects[i]
		}
		entries = append(entries, DriveEntry{Starred: info.Starred, ID: info.ID, Name: name, Type: "folder", LastModified: time.Time{},
			AccountID: account.ID.String(), AccountName: accountName, ProviderSlug: provider.Slug,
		})
	}
	for _, object := range page.Objects {
		name := displayName(object.Key)
		if name == "" || strings.HasSuffix(object.Key, "/") {
			continue // directory marker
		}
		entries = append(entries, DriveEntry{
			Starred: object.Starred, ID: object.ID, Name: name, Type: "file", Size: object.Size, ContentType: object.ContentType,
			LastModified: object.LastModified,
			AccountID:    account.ID.String(), AccountName: accountName, ProviderSlug: provider.Slug,
		})
		entries[len(entries)-1].markShortcut(object)
	}
	return entries
}
