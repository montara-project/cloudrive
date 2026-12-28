package connectors

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
)

var ErrAmbiguousPath = fmt.Errorf("ambiguous drive path: %w", ErrCollision)

// Resolve unambiguous names normally. For duplicate ancestors, check the
// complete parent chain by ID before fetching media. Never cache an ID
// selected from a set of same-name matches.
func (c *gdriveConnector) resolveDownload(ctx context.Context, client *http.Client, key, id string) (driveFile, bool, error) {
	if id == "" {
		return c.resolve(ctx, client, key)
	}
	parent := c.rootFolder
	if dir := pathDir(key); dir != "" {
		f, ok, err := c.resolve(ctx, client, dir)
		if errors.Is(err, ErrAmbiguousPath) {
			settings, _ := json.Marshal(map[string]string{"root_folder_id": c.rootFolder})
			s, err := c.files701(ctx, settings)
			if err != nil {
				return driveFile{}, false, err
			}
			source, actual, _, err := s.path(id, false)
			if err != nil || actual != key || source.MimeType == folderMime {
				return driveFile{}, false, err
			}
			var file driveFile
			err = c.readMetadata(ctx, client, id, url.Values{"fields": {"id,name,size,mimeType,modifiedTime,parents,trashed,capabilities(canDownload)"}}, &file)
			return file, err == nil && !file.Trashed && file.Name == source.Name && len(file.Parents) == 1 && file.Parents[0] == source.Parents[0], err
		}
		if err != nil || !ok || f.MimeType != folderMime || f.ID == "" {
			return driveFile{}, false, err
		}
		parent = f.ID
	}
	name := baseName(key)
	params := url.Values{
		"q":        {driveNameQuery(name, parent)},
		"fields":   {"nextPageToken,incompleteSearch,files(id,name,mimeType,size,modifiedTime,capabilities(canDownload))"},
		"pageSize": {"100"},
	}
	seen := map[string]bool{}
	for len(seen) < 10 {
		var page struct {
			Files            []driveFile
			NextPageToken    string
			IncompleteSearch bool
		}
		if err := c.readMetadata(ctx, client, "", params, &page); err != nil {
			return driveFile{}, false, err
		}
		if page.IncompleteSearch {
			return driveFile{}, false, ErrAmbiguousPath
		}
		for _, f := range page.Files {
			if f.ID != id {
				continue
			}
			if f.Name != name || f.MimeType == "" || f.MimeType == folderMime {
				return driveFile{}, false, ErrMissing
			}
			return f, true, nil
		}
		if page.NextPageToken == "" {
			return driveFile{}, false, nil
		}
		if seen[page.NextPageToken] {
			break
		}
		seen[page.NextPageToken] = true
		params.Set("pageToken", page.NextPageToken)
	}
	return driveFile{}, false, ErrAmbiguousPath
}

func driveNameQuery(name, parent string) string {
	return fmt.Sprintf("name = %s and %s in parents and trashed = false", driveQuote(name), driveQuote(parent))
}
