package connectors

import (
	"context"
	"net/url"
)

// A shortcut belongs to a pool only if the connected user and the target's
// owner still match the Google identities recorded when the pool was created.
type PoolLocationTarget struct{ Member, Owner string }

type PoolLocation struct {
	FolderID string `json:"folder_id"`
	ID       string `json:"id"`
	Path     string `json:"path"`
	Shortcut bool   `json:"shortcut"`
}

type PoolLocationSource interface {
	PoolLocations(context.Context, map[string]PoolLocationTarget) ([]PoolLocation, bool)
}

// PoolLocations scans shortcuts once per account, regardless of how many pools it uses.
func (c *gdriveConnector) PoolLocations(ctx context.Context, targets map[string]PoolLocationTarget) ([]PoolLocation, bool) {
	client, err := c.poolClient(ctx)
	if err != nil {
		return nil, true
	}
	var about struct{ User poolUser }
	if err = c.categoryRead(ctx, client, "/about", url.Values{"fields": {"user(permissionId)"}}, &about); err != nil || about.User.PermissionID == "" {
		return nil, true
	}
	root, err := c.metadataRoot(ctx, client)
	if err != nil {
		return nil, true
	}
	folders := map[string]driveFile{}
	parent := func(id string) (driveFile, error) {
		if f, ok := folders[id]; ok {
			return f, nil
		}
		f, err := c.poolFolder(ctx, client, id)
		if err != nil {
			return driveFile{}, err
		}
		row := driveFile{ID: f.ID, Name: f.Name, MimeType: f.MimeType, Parents: []string{f.ParentID}}
		folders[id] = row
		return row, nil
	}
	var out []PoolLocation
	partial := false
	seen := map[string]bool{}
	add := func(target string, f driveFile) {
		if seen[f.ID] {
			return
		}
		prefix, ok, err := metadataPrefix(f, root, parent)
		if err != nil || !ok {
			partial = true
			return
		}
		seen[f.ID] = true
		out = append(out, PoolLocation{FolderID: target, ID: f.ID, Path: prefix + f.Name, Shortcut: f.MimeType == shortcutMime})
	}
	verified := map[string]bool{}
	verify := func(id string) bool {
		if ok, done := verified[id]; done {
			return ok
		}
		t, ok := targets[id]
		if !ok {
			return false
		}
		verified[id] = false
		if t.Member != about.User.PermissionID {
			partial = true
			return false
		}
		folder, err := c.poolFolder(ctx, client, id)
		if err != nil || !folder.CanListChildren || folder.Owner.PermissionID != t.Owner || folder.OwnedByMe != (t.Member == t.Owner) {
			partial = true
			return false
		}
		if folder.OwnedByMe {
			add(id, driveFile{ID: id, Name: folder.Name, MimeType: folderMime, Parents: []string{folder.ParentID}})
		}
		verified[id] = true
		return true
	}
	for id, t := range targets {
		if t.Member == t.Owner {
			verify(id)
		}
	}
	q := url.Values{
		"q":        {"mimeType = " + driveQuote(shortcutMime) + " and trashed = false"},
		"pageSize": {"1000"},
		"fields":   {"nextPageToken,incompleteSearch,files(id,name,mimeType,parents,trashed,shortcutDetails(targetId,targetMimeType))"},
	}
	// Bound Google requests per account and mark truncated scans as partial.
	for page := 0; page < 10; page++ {
		var result struct {
			Files            []driveFile
			NextPageToken    string
			IncompleteSearch bool
		}
		if err := c.categoryRead(ctx, client, "/files", q, &result); err != nil {
			return out, true
		}
		partial = partial || result.IncompleteSearch
		for _, f := range result.Files {
			d := f.ShortcutDetails
			if f.MimeType != shortcutMime || f.Trashed || !googleReadID.MatchString(f.ID) || d.TargetMimeType != folderMime || f.ID == d.TargetID || len(f.Parents) != 1 {
				continue
			}
			if verify(d.TargetID) {
				add(d.TargetID, f)
			}
		}
		if result.NextPageToken == "" {
			return out, partial
		}
		if q.Get("pageToken") == result.NextPageToken {
			break
		}
		q.Set("pageToken", result.NextPageToken)
	}
	return out, true
}
