package connectors

import (
	"context"
	"errors"
	"net/url"
)

type GoogleDriveSource struct{ ID, Name string }

type GoogleDriveCategorySource interface {
	CategoryDrives(ctx context.Context, token string) ([]GoogleDriveSource, string, error)
	CategoryDrive(ctx context.Context, driveID, token, watermark string, delta bool) (GoogleCategoryPage, error)
}

type categoryDrivesKey struct{}

// WithCategoryDrives excludes member drives from the user corpus. Use the
// scheduler's completed discovery instead of listing memberships per page.
func WithCategoryDrives(ctx context.Context, ids []string) context.Context {
	members := make(map[string]bool, len(ids))
	for _, id := range ids {
		if id != "" {
			members[id] = true
		}
	}
	return context.WithValue(ctx, categoryDrivesKey{}, members)
}

// CategoryDrives returns one page, including hidden drives. An empty page
// with a continuation is not evidence that membership was revoked.
func (c *gdriveConnector) CategoryDrives(ctx context.Context, token string) ([]GoogleDriveSource, string, error) {
	if c.rootFolder != "root" {
		return nil, "", ErrDenied
	}
	client, err := c.client(ctx)
	if err != nil {
		return nil, "", err
	}
	params := url.Values{"pageSize": {"100"}, "fields": {"nextPageToken,drives(id,name)"}}
	if token != "" {
		params.Set("pageToken", token)
	}
	var result struct {
		Drives        []GoogleDriveSource
		NextPageToken string
	}
	if err := c.categoryRead(ctx, client, "/drives", params, &result); err != nil {
		return nil, "", err
	}
	if token != "" && result.NextPageToken == token {
		return nil, "", ErrCategoryCursor
	}
	for _, drive := range result.Drives {
		if !googleReadID.MatchString(drive.ID) || drive.Name == "" {
			return nil, "", ErrInvalidPath
		}
	}
	return result.Drives, result.NextPageToken, nil
}

func (c *gdriveConnector) CategoryDrive(ctx context.Context, driveID, token, watermark string, delta bool) (GoogleCategoryPage, error) {
	if c.rootFolder != "root" {
		return GoogleCategoryPage{}, ErrDenied
	}
	if !googleReadID.MatchString(driveID) || driveID == "root" {
		return GoogleCategoryPage{}, ErrInvalidPath
	}
	page, err := c.categoryGoogle(ctx, driveID, token, watermark, delta)
	if errors.Is(err, ErrMissing) {
		return GoogleCategoryPage{}, ErrDenied
	}
	if err != nil {
		return GoogleCategoryPage{}, err
	}
	return page, nil
}

func (f categoryFile) sharedWithMe() bool {
	return f.DriveID != "" || f.SharedWithMeTime != "" || (f.OwnedByMe != nil && !*f.OwnedByMe)
}

func (f categoryFile) categoryItem(prefix, source string) MetadataItem {
	item := f.metadataItem(prefix, source == "my_drive")
	item.Source = source
	if source == "shared_with_me" && len(f.Owners) > 0 {
		item.Owner = f.Owners[0].DisplayName
	}
	item.DriveID = f.DriveID
	item.NoDownload = f.Capabilities.CanDownload != nil && !*f.Capabilities.CanDownload
	return item
}

// Drive-scoped reads establish ancestry. Keep parent IDs without walking
// the folder hierarchy or touching the user's parent snapshot.
func (page *GoogleCategoryPage) addDriveFiles(files map[string]categoryFile, driveID string, delta bool) {
	for id, f := range files {
		if f.ID == driveID {
			continue
		}
		switch {
		case f.Trashed || f.MimeType == shortcutMime || (f.DriveID != "" && f.DriveID != driveID):
			if delta {
				page.Removed = append(page.Removed, id)
			}
		case f.MimeType == folderMime:
			page.ChangedFolders = append(page.ChangedFolders, id)
		default:
			f.DriveID = driveID
			item := f.categoryItem("", "shared_drive")
			page.Items = append(page.Items, item)
			if item.ParentID != "" && item.ParentID != driveID {
				page.Ancestors = append(page.Ancestors, item.ParentID)
			}
		}
	}
}
