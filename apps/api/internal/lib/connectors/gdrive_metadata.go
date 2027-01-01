package connectors

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"sync"
)

// MetadataPage contains one provider page. Even an empty page can have a
// continuation token, particularly when filtering by a configured subtree.
type MetadataPage struct {
	Breadcrumbs []string
	File        bool
	Items       []MetadataItem
	Next        string
	Partial     bool
}
type MetadataItem struct {
	Source, DriveID string
	Object
	Name, Prefix, Owner, ParentID string
	Folder, Unlinked, OwnedByMe   bool
	NoDownload                    bool
	// Ancestors are the folder IDs this account found above a file.
	Ancestors []string
}
type MetadataLister interface {
	Metadata(context.Context, string, string, string) (MetadataPage, error)
}

func (c *gdriveConnector) readMetadata(ctx context.Context, client *http.Client, id string, params url.Values, dst any) error {
	endpoint := driveAPI + "/files"
	if id != "" {
		endpoint += "/" + url.PathEscape(id)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint+"?"+params.Encode(), nil)
	if err != nil {
		return err
	}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return c.driveError(resp, "metadata")
	}
	return json.NewDecoder(resp.Body).Decode(dst)
}

func (c *gdriveConnector) metadata(ctx context.Context, view, term, token string) (MetadataPage, error) {
	if view == "browse" {
		return c.browse(ctx, term, token)
	}
	var filter string
	switch view {
	case "trash":
		filter = "trashed = true"
	case "shared":
		if c.rootFolder != "root" {
			return MetadataPage{}, ErrNotSupported
		}
		filter = "sharedWithMe"
	case "starred":
		filter = "starred = true"
	case "starred-folders":
		filter = "starred = true and mimeType = " + driveQuote(folderMime)
	case "recent":
		filter = "mimeType != " + driveQuote(folderMime)
	case "search", "search-folders":
		if strings.TrimSpace(term) == "" || len(term) > 800 {
			return MetadataPage{}, ErrInvalidPath
		}
		filter = "name contains " + driveQuote(term)
		// The category index holds every other file.
		if view == "search-folders" {
			filter += " and (mimeType = " + driveQuote(folderMime) + " or mimeType = " + driveQuote(shortcutMime) + ")"
		}
	default:
		return MetadataPage{}, ErrNotSupported
	}
	if view != "trash" {
		filter += " and trashed = false"
	}
	params := url.Values{
		"q":        {filter},
		"pageSize": {"100"},
		"orderBy":  {"modifiedTime desc"},
		"fields":   {"nextPageToken,incompleteSearch,files(id,name,mimeType,size,modifiedTime,parents,trashed,starred,ownedByMe,shortcutDetails(targetId,targetMimeType))"},
	}
	if view == "shared" {
		params.Set("fields", "nextPageToken,incompleteSearch,files(id,name,mimeType,size,modifiedTime,owners(displayName),trashed,shortcutDetails(targetId,targetMimeType))")
	}
	if token != "" {
		params.Set("pageToken", token)
	}
	client, err := c.client(ctx)
	if err != nil {
		return MetadataPage{}, err
	}
	var result struct {
		Files            []driveFile
		NextPageToken    string
		IncompleteSearch bool
	}
	if err = c.readMetadata(ctx, client, "", params, &result); err != nil {
		return MetadataPage{}, err
	}
	page := MetadataPage{Next: result.NextPageToken, Partial: result.IncompleteSearch}
	if token != "" && token == page.Next {
		return MetadataPage{}, ErrInvalidPath
	}
	if len(result.Files) == 0 {
		return page, nil
	}

	// A shared item can be an independent read-only entry point.
	if view == "shared" {
		for _, f := range result.Files {
			if f.ID == "" || f.Trashed {
				continue
			}
			item := f.metadataItem("", false)
			if len(f.Owners) > 0 {
				item.Owner = f.Owners[0].DisplayName
			}
			page.Items = append(page.Items, item)
		}
		return page, nil
	}

	root, err := c.metadataRoot(ctx, client)
	if err != nil {
		return MetadataPage{}, err
	}
	// Cache individual parent reads only within this request. Never populate
	// the path cache from search results (names are not unique).
	var parents sync.Map
	parent := func(id string) (driveFile, error) {
		load, _ := parents.LoadOrStore(id, sync.OnceValues(func() (driveFile, error) {
			var folder driveFile
			err := c.readMetadata(ctx, client, id, url.Values{"fields": {"id,name,mimeType,parents,trashed"}}, &folder)
			return folder, err
		}))
		return load.(func() (driveFile, error))()
	}
	type row struct {
		item    MetadataItem
		partial bool
	}
	rows := make([]row, len(result.Files))
	var wg sync.WaitGroup
	slots := make(chan struct{}, 6)
	for i, f := range result.Files {
		if f.ID == "" || f.ID == root || f.Trashed != (view == "trash") {
			continue
		}
		slots <- struct{}{}
		wg.Go(func() {
			defer func() { <-slots }()
			var ancestors []string
			prefix, ok, err := metadataPrefix(f, root, func(id string) (driveFile, error) {
				ancestors = append(ancestors, id)
				return parent(id)
			})
			// Trashed descendants are represented by their top-level folder.
			if view == "trash" && err == errTrashedParent {
				return
			}
			rows[i].partial = err != nil
			if !ok && (view == "trash" || c.rootFolder != "root") {
				return
			}
			rows[i].item = f.metadataItem(prefix, ok)
			rows[i].item.Ancestors = ancestors
		})
	}
	wg.Wait()
	if ctx.Err() != nil {
		page.Partial = true
	}
	for _, r := range rows {
		if r.item.ID != "" {
			page.Items = append(page.Items, r.item)
		}
		page.Partial = page.Partial || r.partial
	}
	return page, nil
}

var errTrashedParent = fmt.Errorf("trashed parent: %w", ErrMissing)

func metadataPrefix(f driveFile, root string, parent func(string) (driveFile, error)) (string, bool, error) {
	seen := map[string]bool{f.ID: true}
	prefix := ""
	for len(f.Parents) == 1 && len(seen) <= 100 {
		id := f.Parents[0]
		if id == "" || seen[id] || strings.Contains(f.Name, "/") || f.Name == "" || f.Name == "." || f.Name == ".." {
			return "", false, ErrInvalidPath
		}
		if id == root {
			return prefix, true, nil
		}
		seen[id] = true
		folder, err := parent(id)
		if err != nil {
			return "", false, err
		}
		if folder.ID != id || folder.MimeType != folderMime {
			return "", false, ErrMissing
		}
		if folder.Trashed {
			return "", false, errTrashedParent
		}
		prefix = folder.Name + "/" + prefix
		f = folder
	}
	return "", false, nil
}

func (f driveFile) metadataItem(prefix string, linked bool) MetadataItem {
	var parent string
	if len(f.Parents) == 1 {
		parent = f.Parents[0]
	}
	return MetadataItem{ParentID: parent,
		Object: Object{ShortcutMime: f.ShortcutDetails.TargetMimeType, ShortcutTarget: f.ShortcutDetails.TargetID, Starred: f.Starred, ID: f.ID, Key: prefix + f.Name, Size: f.Size, ContentType: f.MimeType, LastModified: f.ModTime},
		Name:   f.Name, Prefix: prefix, Folder: f.MimeType == folderMime, Unlinked: !linked, OwnedByMe: f.OwnedByMe,
	}
}

func (c *gdriveConnector) metadataRoot(ctx context.Context, client *http.Client) (string, error) {
	// Google returns the real root ID in parents, never the "root" alias.
	root := c.rootFolder
	if root == "root" {
		var f driveFile
		if err := c.readMetadata(ctx, client, root, url.Values{"fields": {"id"}}, &f); err != nil {
			return "", err
		}
		if f.ID == "" {
			return "", ErrMissing
		}
		root = f.ID
	}
	return root, nil
}
