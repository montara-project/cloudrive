package connectors

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
)

var ErrAmbiguousPath = fmt.Errorf("ambiguous drive path: %w", ErrCollision)

// Only a download with a stable ID can disambiguate the leaf. Resolve all
// ancestors normally and ask Google for live children of that exact parent.
// Never fetch an arbitrary caller-supplied ID or cache a selection by name.
func (c *gdriveConnector) resolveDownload(ctx context.Context, client *http.Client, key, id string) (driveFile, bool, error) {
	if id == "" {
		return c.resolve(ctx, client, key)
	}
	parent := c.rootFolder
	if dir := pathDir(key); dir != "" {
		f, ok, err := c.resolve(ctx, client, dir)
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
