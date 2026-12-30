package connectors

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strings"

	"github.com/minio/minio-go/v7"
)

var ErrCategoryQuota = errors.New("category rate limit exceeded")

// CategoryConnector checks that the cached connector still represents the
// selected root even before a registry generation change propagates.
func (r *Registry) CategoryConnector(ctx context.Context, a AccountInput, protocol, slug string) (Connector, error) {
	if _, err := r.For(ctx, a, protocol, slug); err != nil {
		return nil, err
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	e, ok := r.cache[a.ID]
	id := e.transferIdentity
	if !ok || id.account != a.ID || id.settings != string(a.Settings) || id.protocol != protocol || id.slug != slug {
		return nil, ErrDenied
	}
	return e.conn, nil
}

// CategoryObjects reads one metadata page. The gateway versions for Graph
// and Dropbox omit directories and may truncate without a continuation.
func CategoryObjects(ctx context.Context, conn Connector, prefix, token string, limit int) (ListPage, error) {
	switch c := conn.(type) {
	case *onedriveConnector:
		return c.categoryPage(ctx, prefix, token)
	case *dropboxConnector:
		return c.categoryPage(ctx, prefix, token, limit)
	case *localConnector:
		return c.listObjects(ctx, prefix, token, limit, true)
	case *s3Connector:
		// Core.ListObjectsV2 uses a background context. Bind this page's
		// transport to the caller without mutating the shared client.
		opts := c.options
		opts.Transport = categoryTransport{ctx, opts.Transport}
		opts.MaxRetries = 1
		core, err := minio.NewCore(c.endpoint, &opts)
		if err != nil {
			return ListPage{}, err
		}
		pageClient := *c
		pageClient.core = core
		page, err := pageClient.listObjects(prefix, "", token, limit, true)
		if err != nil {
			switch minio.ToErrorResponse(err).Code {
			case "AccessDenied", "InvalidAccessKeyId", "NoSuchBucket":
				return ListPage{}, ErrDenied
			case "SlowDown", "Throttling", "TooManyRequests":
				return ListPage{}, ErrCategoryQuota
			case "InvalidArgument", "InvalidToken":
				if token != "" {
					return ListPage{}, ErrCategoryCursor
				}
			}
		}
		return page, err
	case *smbConnector:
		return c.listObjects(ctx, prefix, token, limit, true)
	default:
		return conn.ListObjects(ctx, prefix, "", token, limit)
	}
}

func (c *dropboxConnector) categoryPage(ctx context.Context, prefix, token string, limit int) (ListPage, error) {
	return c.folderPage(ctx, prefix, token, limit, false)
}

func (c *dropboxConnector) folderPage(ctx context.Context, prefix, token string, limit int, mounted bool) (ListPage, error) {
	var result struct {
		Entries []dropboxEntry `json:"entries"`
		Cursor  string         `json:"cursor"`
		More    bool           `json:"has_more"`
	}
	op := "/files/list_folder"
	body := map[string]any{"path": strings.TrimRight(c.dropboxFull(prefix), "/"), "limit": limit, "include_mounted_folders": mounted}
	if token != "" {
		op += "/continue"
		body = map[string]any{"cursor": token}
	}
	if err := c.rpc(ctx, c.client(ctx), op, body, &result); err != nil {
		return ListPage{}, err
	}
	page := ListPage{IsTruncated: result.More}
	if result.More {
		page.NextContinuationToken = result.Cursor
	}
	for _, f := range result.Entries {
		key := prefix + f.Name
		if f.isFolder() {
			page.CommonPrefixes = append(page.CommonPrefixes, key+"/")
		} else if f.Tag == "file" {
			page.Objects = append(page.Objects, Object{ID: f.ID, Key: key, Size: f.Size, LastModified: f.ServerModified})
		}
	}
	return page, nil
}

func (c *onedriveConnector) categoryPage(ctx context.Context, prefix, token string) (ListPage, error) {
	base := graphAPI + "/drives/" + url.PathEscape(c.driveID) + "/root"
	if c.rootItem != "root" {
		base = graphAPI + "/drives/" + url.PathEscape(c.driveID) + "/items/" + url.PathEscape(c.rootItem)
	}
	if prefix != "" {
		base += ":/" + encodeGraphPath(prefix) + ":"
	}
	base += "/children"
	endpoint := base + "?$select=id,name,size,file,folder,lastModifiedDateTime,remoteItem&$top=100"
	if token != "" {
		endpoint = base + "?" + token
	}
	var result struct {
		Items []struct {
			graphItem
			Remote *struct{} `json:"remoteItem"`
		} `json:"value"`
		Next string `json:"@odata.nextLink"`
	}
	if err := c.get(ctx, c.client(ctx), endpoint, "children", &result); err != nil {
		return ListPage{}, err
	}
	page := ListPage{}
	if result.Next != "" {
		next, err := url.Parse(result.Next)
		if err != nil || next.Scheme != "https" || next.Host != "graph.microsoft.com" || next.RawQuery == "" {
			return ListPage{}, ErrInvalidPath
		}
		// Always rebuild the path from the current authorized root.
		page.IsTruncated = true
		page.NextContinuationToken = next.RawQuery
	}
	for _, f := range result.Items {
		if f.Remote != nil {
			continue
		}
		key := prefix + f.Name
		if f.isFolder() {
			page.CommonPrefixes = append(page.CommonPrefixes, key+"/")
		} else if f.File != nil {
			page.Objects = append(page.Objects, Object{ID: f.ID, Key: key, Size: f.Size, LastModified: f.LastModifiedDateTime, ContentType: f.File.MimeType})
		}
	}
	return page, nil
}

type categoryTransport struct {
	ctx  context.Context
	base http.RoundTripper
}

func (t categoryTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	return t.base.RoundTrip(req.WithContext(t.ctx))
}
