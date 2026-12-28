package connectors

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
)

// WithoutVirtualBlobs is the view of an account for everyone but the pools:
// pool blobs are not listed and every operation on one is refused.
func WithoutVirtualBlobs(conn Connector) Connector { return blobGuard{conn} }

type blobGuard struct{ Connector }

func refuseBlob(names ...string) error {
	if slices.ContainsFunc(names, IsVirtualBlob) {
		return ErrVirtualBlob
	}
	return nil
}

func (g blobGuard) PutObject(ctx context.Context, key string, r io.Reader, size int64, contentType string) (Object, error) {
	if err := refuseBlob(key); err != nil {
		return Object{}, err
	}
	return g.Connector.PutObject(ctx, key, r, size, contentType)
}

func (g blobGuard) GetObject(ctx context.Context, key string) (io.ReadCloser, Object, error) {
	if err := refuseBlob(key); err != nil {
		return nil, Object{}, err
	}
	return g.Connector.GetObject(ctx, key)
}

func (g blobGuard) StatObject(ctx context.Context, key string) (Object, error) {
	if err := refuseBlob(key); err != nil {
		return Object{}, err
	}
	return g.Connector.StatObject(ctx, key)
}

func (g blobGuard) DeleteObject(ctx context.Context, key string) error {
	if err := refuseBlob(key); err != nil {
		return err
	}
	return g.Connector.DeleteObject(ctx, key)
}

func (g blobGuard) CreateMultipartUpload(ctx context.Context, key, contentType string) (MultipartInfo, error) {
	if err := refuseBlob(key); err != nil {
		return MultipartInfo{}, err
	}
	return g.Connector.CreateMultipartUpload(ctx, key, contentType)
}

func (g blobGuard) UploadPart(ctx context.Context, key, uploadID string, part int, r io.Reader, size int64) (string, error) {
	if err := refuseBlob(key); err != nil {
		return "", err
	}
	return g.Connector.UploadPart(ctx, key, uploadID, part, r, size)
}

func (g blobGuard) CompleteMultipartUpload(ctx context.Context, key, uploadID string, parts []CompletedPart) (Object, error) {
	if err := refuseBlob(key); err != nil {
		return Object{}, err
	}
	return g.Connector.CompleteMultipartUpload(ctx, key, uploadID, parts)
}

func (g blobGuard) AbortMultipartUpload(ctx context.Context, key, uploadID string) error {
	if err := refuseBlob(key); err != nil {
		return err
	}
	return g.Connector.AbortMultipartUpload(ctx, key, uploadID)
}

// ListObjects reads on while a page holds nothing but blobs, so that a full
// pool account does not look empty. FolderObjects stays in prefix order.
func (g blobGuard) ListObjects(ctx context.Context, prefix, delimiter, token string, maxKeys int) (ListPage, error) {
	for {
		page, err := g.Connector.ListObjects(ctx, prefix, delimiter, token, maxKeys)
		if err != nil {
			return ListPage{}, err
		}
		out := ListPage{IsTruncated: page.IsTruncated, NextContinuationToken: page.NextContinuationToken}
		for _, o := range page.Objects {
			if !IsVirtualBlob(o.Key) {
				out.Objects = append(out.Objects, o)
			}
		}
		for i, p := range page.CommonPrefixes {
			if IsVirtualBlob(p) {
				continue
			}
			out.CommonPrefixes = append(out.CommonPrefixes, p)
			if i < len(page.FolderObjects) {
				out.FolderObjects = append(out.FolderObjects, page.FolderObjects[i])
			}
		}
		hidden := len(page.Objects) + len(page.CommonPrefixes) - len(out.Objects) - len(out.CommonPrefixes)
		if hidden == 0 || !page.IsTruncated || len(out.Objects)+len(out.CommonPrefixes) > 0 {
			return out, nil
		}
		if page.NextContinuationToken == "" || page.NextContinuationToken == token {
			return ListPage{}, errors.New("invalid continuation token from provider")
		}
		token = page.NextContinuationToken
	}
}

// Metadata lists Google files without the blobs of virtual pools.
func (c *gdriveConnector) Metadata(ctx context.Context, view, term, token string) (MetadataPage, error) {
	page, err := c.metadata(ctx, view, term, token)
	page.Items = slices.DeleteFunc(page.Items, func(item MetadataItem) bool { return IsVirtualBlob(item.Key) })
	return page, err
}

// refuseBlobTree protects a pool account whose root lies inside a folder that
// this account is about to remove with everything in it.
func refuseBlobTree(ctx context.Context, conn Connector, key string) error {
	for dirs := []string{strings.TrimSuffix(key, "/") + "/"}; len(dirs) > 0; dirs = dirs[1:] {
		for token := ""; ; {
			page, err := conn.ListObjects(ctx, dirs[0], "/", token, 1000)
			if err != nil {
				return err
			}
			for _, o := range page.Objects {
				if IsVirtualBlob(o.Key) {
					return ErrVirtualBlob
				}
			}
			dirs = append(dirs, page.CommonPrefixes...)
			if !page.IsTruncated {
				break
			}
			if page.NextContinuationToken == "" || page.NextContinuationToken == token {
				return errors.New("invalid continuation token from provider")
			}
			token = page.NextContinuationToken
		}
	}
	return nil
}

// refuseBlobFolder is refuseBlobTree for Google, where the reverse is cheap:
// find the few folders that hold blobs and walk up from them.
func (c *gdriveConnector) refuseBlobFolder(ctx context.Context, client *http.Client, folder string) error {
	query := "name contains 'cloudrive-' and mimeType != " + driveQuote(folderMime)
	checked, token := map[string]bool{}, ""
	for range 100 {
		params := url.Values{"q": {query}, "pageSize": {"1000"}, "fields": {"nextPageToken,incompleteSearch,files(id,name,parents)"}}
		if token != "" {
			params.Set("pageToken", token)
		}
		var page struct {
			Files            []driveFile
			NextPageToken    string
			IncompleteSearch bool
		}
		if err := c.readMetadata(ctx, client, "", params, &page); err != nil {
			return err
		}
		if page.IncompleteSearch {
			return ErrVirtualBlob
		}
		found := false
		for _, f := range page.Files {
			if !IsVirtualBlob(f.Name) || len(f.Parents) != 1 || checked[f.Parents[0]] {
				continue
			}
			parent := f.Parents[0]
			if err := c.refuseAncestor(ctx, client, folder, parent); err != nil {
				return err
			}
			checked[parent], found = true, true
			query += " and not " + driveQuote(parent) + " in parents"
		}
		switch {
		case found: // skip the other blobs of these folders
			token = ""
		case page.NextPageToken == "":
			return nil
		default:
			token = page.NextPageToken
		}
	}
	return ErrVirtualBlob // not proven safe
}

func (c *gdriveConnector) refuseAncestor(ctx context.Context, client *http.Client, folder, id string) error {
	for range 100 {
		if id == folder {
			return ErrVirtualBlob
		}
		var f driveFile
		err := c.readMetadata(ctx, client, id, url.Values{"fields": {"id,parents"}}, &f)
		if errors.Is(err, ErrMissing) || err == nil && len(f.Parents) == 0 {
			return nil // the top of what this account can see
		}
		if err != nil {
			return err
		}
		id = f.Parents[0]
	}
	return ErrVirtualBlob
}

// refuseBlobFolder reads the whole tree by ID. Dropbox lists it recursively.
func (c *dropboxConnector) refuseBlobFolder(ctx context.Context, client *http.Client, id string) error {
	path, body := "/files/list_folder", any(map[string]any{"path": id, "recursive": true})
	for {
		var page struct {
			Entries []dropboxEntry `json:"entries"`
			Cursor  string         `json:"cursor"`
			HasMore bool           `json:"has_more"`
		}
		if err := c.rpc(ctx, client, path, body, &page); err != nil {
			return err
		}
		for _, e := range page.Entries {
			if IsVirtualBlob(e.Name) {
				return ErrVirtualBlob
			}
		}
		if !page.HasMore {
			return nil
		}
		if page.Cursor == "" {
			return errors.New("invalid cursor from Dropbox")
		}
		path, body = "/files/list_folder/continue", map[string]string{"cursor": page.Cursor}
	}
}

// refuseBlobFolder reads the whole tree by ID. The search index of OneDrive
// lags behind, so every folder is listed.
func (c *onedriveConnector) refuseBlobFolder(ctx context.Context, client *http.Client, id string) error {
	for ids := []string{id}; len(ids) > 0; ids = ids[1:] {
		next := graphAPI + "/drives/" + c.driveID + "/items/" + url.PathEscape(ids[0]) + "/children?$select=id,name,folder&$top=200"
		for next != "" {
			var page struct {
				Value    []graphItem `json:"value"`
				NextLink string      `json:"@odata.nextLink"`
			}
			if err := c.get(ctx, client, next, "children", &page); err != nil {
				return err
			}
			for _, item := range page.Value {
				if IsVirtualBlob(item.Name) {
					return ErrVirtualBlob
				}
				if item.isFolder() {
					ids = append(ids, item.ID)
				}
			}
			if page.NextLink == next {
				return errors.New("invalid next link from OneDrive")
			}
			next = page.NextLink
		}
	}
	return nil
}
