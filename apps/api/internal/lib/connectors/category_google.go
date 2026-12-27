package connectors

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"time"

	"golang.org/x/oauth2"
)

// GoogleCategoryPage carries a changes watermark across the initial files
// listing. A removed change may not include its type or any parent details.
type GoogleCategoryPage struct {
	MetadataPage
	Watermark                          string
	Removed, Ancestors, ChangedFolders []string
}

type GoogleCategorySource interface {
	CategoryGoogle(context.Context, string, string, bool) (GoogleCategoryPage, error)
}

var ErrCategoryCursor = errors.New("expired category continuation")

func (c *gdriveConnector) CategoryGoogle(ctx context.Context, token, watermark string, delta bool) (GoogleCategoryPage, error) {
	var page GoogleCategoryPage
	client, err := c.client(ctx)
	if err != nil {
		return page, err
	}
	// Pace ancestry lookups as well as pages. Each scanner issues at most
	// one request at a time, independent of foreground Google traffic.
	var last time.Time
	read := func(endpoint string, q url.Values, v any) error {
		if delay := time.Until(last.Add(100 * time.Millisecond)); delay > 0 {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(delay):
			}
		}
		last = time.Now()
		q.Set("supportsAllDrives", "true")
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, driveAPI+endpoint+"?"+q.Encode(), nil)
		if err != nil {
			return err
		}
		resp, err := client.Do(req)
		if err != nil {
			var oauthErr *oauth2.RetrieveError
			if errors.As(err, &oauthErr) && oauthErr.ErrorCode == "invalid_grant" {
				return ErrDenied
			}
			return err
		}
		defer resp.Body.Close()
		if resp.StatusCode >= 300 {
			if q.Has("pageToken") && (resp.StatusCode == 400 || resp.StatusCode == 410) {
				return ErrCategoryCursor
			}
			return c.driveError(resp, "category")
		}
		return json.NewDecoder(resp.Body).Decode(v)
	}
	folder := func(id string) (driveFile, error) {
		var f driveFile
		if !googleReadID.MatchString(id) {
			return f, ErrInvalidPath
		}
		err := read("/files/"+url.PathEscape(id), url.Values{"fields": {"id,name,mimeType,parents,trashed,capabilities(canListChildren)"}}, &f)
		return f, err
	}
	root, err := folder(c.rootFolder)
	if errors.Is(err, ErrMissing) {
		return page, ErrDenied
	}
	if err != nil {
		return page, err
	}
	if root.ID == "" || root.Trashed || root.MimeType != folderMime || (c.rootFolder != "root" && root.ID != c.rootFolder) || (root.Capabilities.CanListChildren != nil && !*root.Capabilities.CanListChildren) {
		return page, ErrDenied
	}
	if watermark == "" {
		if delta || token != "" {
			return page, ErrCategoryCursor
		}
		var start struct{ StartPageToken string }
		if err := read("/changes/startPageToken", url.Values{}, &start); err != nil {
			return page, err
		}
		if start.StartPageToken == "" {
			return page, ErrInvalidPath
		}
		watermark = start.StartPageToken
	}
	page.Watermark = watermark
	const fields = "id,name,mimeType,size,modifiedTime,parents,trashed,starred"
	params := url.Values{"pageSize": {"40"}, "includeItemsFromAllDrives": {"true"}}
	files := map[string]driveFile{}
	if delta {
		params.Set("pageToken", watermark)
		params.Set("includeRemoved", "true")
		params.Set("fields", "nextPageToken,newStartPageToken,changes(fileId,removed,file("+fields+"))")
		var changes struct {
			NextPageToken, NewStartPageToken string
			Changes                          []struct {
				FileID  string
				Removed bool
				File    driveFile
			}
		}
		if err := read("/changes", params, &changes); err != nil {
			return page, err
		}
		page.Next = changes.NextPageToken
		page.Watermark = changes.NewStartPageToken
		if page.Next != "" {
			if page.Next == watermark {
				return page, ErrCategoryCursor
			}
			page.Watermark = page.Next
		}
		if page.Watermark == "" {
			return page, ErrCategoryCursor
		}
		for _, ch := range changes.Changes {
			if ch.FileID == "" {
				continue
			} // shared drive event
			if ch.FileID == root.ID && (ch.Removed || ch.File.Trashed) {
				return page, ErrDenied
			}
			if ch.Removed {
				files[ch.FileID] = driveFile{ID: ch.FileID, Trashed: true}
				continue
			}
			if ch.File.ID != ch.FileID || ch.File.MimeType == "" {
				return page, ErrInvalidPath
			}
			files[ch.FileID] = ch.File
		}
	} else {
		params.Set("fields", "nextPageToken,incompleteSearch,files("+fields+")")
		params.Set("q", "trashed = false and mimeType != "+driveQuote(folderMime))
		if token != "" {
			params.Set("pageToken", token)
		}
		var result struct {
			Files            []driveFile
			NextPageToken    string
			IncompleteSearch bool
		}
		if err := read("/files", params, &result); err != nil {
			return page, err
		}
		if result.NextPageToken != "" && result.NextPageToken == token {
			return page, ErrCategoryCursor
		}
		page.Next = result.NextPageToken
		page.Partial = result.IncompleteSearch
		for _, f := range result.Files {
			if f.ID == "" || f.MimeType == "" || f.Name == "" {
				page.Partial = true
				continue
			}
			files[f.ID] = f
		}
	}
	cache := map[string]driveFile{}
	for _, f := range files {
		if f.ID == root.ID {
			continue
		}
		if f.Trashed || f.MimeType == shortcutMime {
			if delta {
				page.Removed = append(page.Removed, f.ID)
			}
			continue
		}
		var ancestors []string
		prefix, linked, err := metadataPrefix(f, root.ID, func(id string) (driveFile, error) {
			ancestors = append(ancestors, id)
			if v, ok := cache[id]; ok {
				return v, nil
			}
			v, err := folder(id)
			if err == nil && v.Capabilities.CanListChildren != nil && !*v.Capabilities.CanListChildren {
				return v, ErrDenied
			}
			if err == nil {
				cache[id] = v
			}
			return v, err
		})
		// Unreachable parents are normal for files shared outside My Drive.
		// Transport and quota errors must never advance the watermark.
		if err != nil && !errors.Is(err, errTrashedParent) {
			if !errors.Is(err, ErrMissing) && !errors.Is(err, ErrInvalidPath) {
				return page, err
			}
			if !delta {
				page.Partial = true
			}
		}
		if !linked {
			if delta {
				page.Removed = append(page.Removed, f.ID)
			}
			continue
		}
		if f.MimeType == folderMime {
			page.ChangedFolders = append(page.ChangedFolders, f.ID)
			continue
		}
		page.Ancestors = append(page.Ancestors, ancestors...)
		page.Items = append(page.Items, f.metadataItem(prefix, true))
	}
	return page, nil
}
