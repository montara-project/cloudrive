package connectors

import (
	"context"
	"net/url"
	"strconv"
	"strings"
)

// The query is anchored at the account root. A supplied ID may only
// disambiguate a child returned by Google for this exact parent and name.
type transferGoogleFile struct {
	ID, Name, MimeType, Version, Size string
	Trashed                           bool
	Capabilities                      struct{ CanDownload, CanCopy, CanTrash, CanAddChildren, CanListChildren bool }
}

const transferFields = "id,name,mimeType,version,size,trashed,capabilities(canCopy,canDownload,canTrash,canAddChildren,canListChildren)"

func (g *gdriveConnector) transferChildren(ctx context.Context, parent, name string) ([]transferGoogleFile, error) {
	client, err := g.client(ctx)
	if err != nil {
		return nil, err
	}
	q := driveQuote(parent) + " in parents and trashed = false"
	if name != "" {
		q = driveNameQuery(name, parent)
	}
	params := url.Values{"q": {q}, "fields": {"nextPageToken,incompleteSearch,files(" + transferFields + ")"}, "pageSize": {"200"}}
	var files []transferGoogleFile
	for i := 0; i < 10; i++ {
		var page struct {
			Files            []transferGoogleFile
			NextPageToken    string
			IncompleteSearch bool
		}
		if err = g.readMetadata(ctx, client, "", params, &page); err != nil {
			return nil, err
		}
		if page.IncompleteSearch {
			return nil, ErrAmbiguousPath
		}
		for _, f := range page.Files {
			if f.ID == "" || f.Trashed || f.MimeType == "" || strings.Contains(f.Name, "/") || !localPath(f.Name) || name != "" && name != f.Name {
				return nil, ErrInvalidPath
			}
			files = append(files, f)
		}
		if page.NextPageToken == "" {
			return files, nil
		}
		params.Set("pageToken", page.NextPageToken)
	}
	return nil, ErrTransferLimit
}

func (g *gdriveConnector) transferResolve(ctx context.Context, key, id string) (transferGoogleFile, error) {
	var found transferGoogleFile
	if key == "" {
		client, err := g.client(ctx)
		if err != nil {
			return found, err
		}
		err = g.readMetadata(ctx, client, g.rootFolder, url.Values{"fields": {transferFields}}, &found)
		if err != nil {
			return found, err
		}
		if found.ID == "" || found.Trashed || found.MimeType != folderMime {
			return found, ErrDenied
		}
		return found, nil
	}
	parents := []string{g.rootFolder}
	parts := strings.Split(key, "/")
	for i, name := range parts {
		var next []string
		for _, parent := range parents {
			files, err := g.transferChildren(ctx, parent, name)
			if err != nil {
				return found, err
			}
			if id == "" && len(files) > 1 {
				return found, ErrCollision
			}
			for _, f := range files {
				if i < len(parts)-1 {
					if f.MimeType == folderMime && f.Capabilities.CanListChildren {
						next = append(next, f.ID)
					}
					if len(next) > 16 {
						return found, ErrAmbiguousPath
					}
					continue
				}
				if id != "" && f.ID != id {
					continue
				}
				if found.ID != "" {
					return found, ErrCollision
				}
				found = f
			}
		}
		parents = next
	}
	if found.ID == "" {
		return found, ErrMissing
	}
	return found, nil
}

func (f transferGoogleFile) object(key string) (Object, error) {
	if strings.HasPrefix(f.MimeType, "application/vnd.google-apps.") {
		return Object{}, ErrTransferNative
	}
	if !f.Capabilities.CanDownload || !f.Capabilities.CanCopy {
		return Object{}, ErrDenied
	}
	size, err := strconv.ParseInt(f.Size, 10, 64)
	if err != nil || size < 0 || f.Version == "" {
		return Object{}, ErrDenied
	}
	return Object{ID: f.ID, Key: key, Size: size, ETag: f.Version, ContentType: f.MimeType}, nil
}

func (g *gdriveConnector) transferParent(ctx context.Context, key string) error {
	f, err := g.transferResolve(ctx, pathDir(key), "")
	if err != nil {
		return err
	}
	if f.MimeType != folderMime || !f.Capabilities.CanAddChildren {
		return ErrDenied
	}
	return nil
}

func (g *gdriveConnector) transferTrash(ctx context.Context, n transferNode) error {
	g.edit.Lock()
	defer g.edit.Unlock()
	f, err := g.transferResolve(ctx, n.Key, n.ID)
	if err != nil {
		return err
	}
	if !f.Capabilities.CanTrash || f.Version != n.ETag {
		return ErrTransferChanged
	}
	client, err := g.client(ctx)
	if err != nil {
		return err
	}
	err = g.patchDrive(ctx, client, f.ID, "trash", url.Values{}, map[string]any{"trashed": true})
	g.mu.Lock()
	clear(g.paths)
	g.mu.Unlock()
	return err
}
