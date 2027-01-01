package connectors

import (
	"context"
	"errors"
	"net/url"
)

type FolderContents struct {
	Files        int    `json:"files"`
	Folders      int    `json:"folders"`
	Bytes        int64  `json:"bytes"`
	UnknownSizes int    `json:"unknown_sizes"`
	CanTrash     bool   `json:"can_trash"`
	Version      string `json:"version"`
	Name         string `json:"name"`
}

var errChildrenUnknown = errors.New("incomplete Google Drive folder listing")

// A pool can be shared with the account. Only its owner may trash it.
func (c *gdriveConnector) CleanupContents(ctx context.Context, id string, probe bool) (FolderContents, error) {
	s, err := c.cleanup(ctx)
	if err != nil {
		return FolderContents{}, err
	}
	f, err := s.read(id)
	if err != nil {
		return FolderContents{}, err
	}
	if f.MimeType != folderMime || *f.Trashed || f.DriveID != "" || s.scope(f) != nil {
		return FolderContents{}, ErrDenied
	}
	totals, err := s.children(f, probe)
	totals.Name = f.Name
	totals.Version = f.item().Version
	totals.CanTrash = f.usable() && f.Capabilities.CanTrash
	return totals, err
}

func (s *cleanupSession) children(f cleanupFile, probe bool) (FolderContents, error) {
	var totals FolderContents
	if !f.Capabilities.CanListChildren {
		return totals, errChildrenUnknown
	}
	q := url.Values{"q": {driveQuote(f.ID) + " in parents and trashed = false"}, "pageSize": {"1000"}, "supportsAllDrives": {"true"}, "includeItemsFromAllDrives": {"true"}, "fields": {"nextPageToken,incompleteSearch,files(id,mimeType,size)"}}
	if probe {
		q.Set("pageSize", "1")
	}
	seen := map[string]bool{}
	for range 100 {
		var page struct {
			Files []struct {
				ID, MimeType string
				Size         *int64 `json:",string"`
			}
			NextPageToken    string
			IncompleteSearch bool
		}
		if err := s.categoryRead(s.ctx, s.client, "/files", q, &page); err != nil {
			return totals, errChildrenUnknown
		}
		if page.Files == nil || page.IncompleteSearch {
			return totals, errChildrenUnknown
		}
		for _, child := range page.Files {
			if child.ID == "" || child.MimeType == "" {
				return totals, errChildrenUnknown
			}
			if seen[child.ID] {
				continue
			}
			seen[child.ID] = true
			if child.MimeType == folderMime {
				totals.Folders++
			} else {
				totals.Files++
				if child.Size == nil || *child.Size < 0 {
					totals.UnknownSizes++
				} else {
					totals.Bytes += *child.Size
				}
			}
		}
		if page.NextPageToken == "" || probe && len(page.Files) > 0 {
			return totals, nil
		}
		if page.NextPageToken == q.Get("pageToken") {
			return totals, errChildrenUnknown
		}
		q.Set("pageToken", page.NextPageToken)
	}
	return totals, errChildrenUnknown
}
