package connectors

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"golang.org/x/oauth2"
)

// graphAPI is the Microsoft Graph v1.0 base URL.
const graphAPI = "https://graph.microsoft.com/v1.0"

// onedriveConnector maps an S3-style key namespace onto OneDrive items rooted
// at the drive from the account's credentials (drive_id). Graph has a real
// path tree addressed by parent item + name, so the connector keeps an
// in-memory path → item cache like the gdrive/dropbox connectors.
type onedriveConnector struct {
	noMultipart
	tokenSrc  oauth2.TokenSource
	accountID string
	driveID   string
	// rootItem is the item id acting as the bucket root ("root" by default).
	rootItem string

	mu      sync.Mutex
	paths   map[string]graphItem
	pathsAt time.Time // see expirePaths
}

type graphItem struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Size int64  `json:"size"`
	File *struct {
		MimeType string `json:"mimeType"`
	} `json:"file"`
	Folder *struct{} `json:"folder"`
	// ParentReference carries the parent id for path building.
	ParentReference *struct {
		ID string `json:"id"`
	} `json:"parentReference"`
	LastModifiedDateTime time.Time `json:"lastModifiedDateTime"`
	// ConflictBehavior is only used in requests; responses ignore it.
	Content struct {
		DownloadURL string `json:"@microsoft.graph.downloadUrl"`
	} `json:"content"`
}

func (i graphItem) isFolder() bool { return i.Folder != nil }

func newOneDriveConnector(reg *Registry, account AccountInput, creds Credentials) (*onedriveConnector, error) {
	oauthCreds := creds.OAuth()
	if oauthCreds.RefreshToken == "" {
		return nil, fmt.Errorf("onedrive account %s requires refresh_token credentials", account.ID)
	}
	if reg.OneDriveClientID == "" || reg.OneDriveClientSecret == "" {
		return nil, fmt.Errorf("onedrive account %s cannot be used: server OAuth client is not configured", account.ID)
	}

	// drive_id is persisted into settings at connect time (Graph profile).
	driveID := ""
	rootItem := "root"
	if len(account.Settings) > 0 {
		var settings struct {
			DriveID  string `json:"drive_id"`
			RootItem string `json:"root_item_id"`
		}
		if err := json.Unmarshal(account.Settings, &settings); err == nil {
			if settings.DriveID != "" {
				driveID = settings.DriveID
			}
			if settings.RootItem != "" {
				rootItem = settings.RootItem
			}
		}
	}
	if driveID == "" {
		return nil, fmt.Errorf("onedrive account %s requires drive_id in settings", account.ID)
	}

	return &onedriveConnector{
		tokenSrc:  reg.tokenSource(account.ID, "onedrive", oauthCreds, onedriveOAuthConfig(reg)),
		accountID: account.ID.String(),
		driveID:   driveID,
		rootItem:  rootItem,
		paths:     map[string]graphItem{},
	}, nil
}

func onedriveOAuthConfig(reg *Registry) *oauth2.Config {
	tenant := reg.OneDriveTenant
	if tenant == "" {
		tenant = "common"
	}
	authority := "https://login.microsoftonline.com/" + url.PathEscape(tenant) + "/oauth2/v2.0"
	return &oauth2.Config{
		ClientID:     reg.OneDriveClientID,
		ClientSecret: reg.OneDriveClientSecret,
		Endpoint: oauth2.Endpoint{
			AuthURL:  authority + "/authorize",
			TokenURL: authority + "/token",
		},
	}
}

func (c *onedriveConnector) client(ctx context.Context) *http.Client {
	return oauth2.NewClient(ctx, c.tokenSrc)
}

// itemPath builds a Graph item path address for a key under the root item.
// Graph supports addressing by path: /drives/{id}/root:/path/to/item, also
// below a folder: /drives/{id}/items/{folder}:/path/to/item
func (c *onedriveConnector) itemPath(key string) string {
	root := fmt.Sprintf("%s/drives/%s/root", graphAPI, c.driveID)
	if c.rootItem != "root" {
		root = fmt.Sprintf("%s/drives/%s/items/%s", graphAPI, c.driveID, url.PathEscape(c.rootItem))
	}
	if key == "" {
		return root
	}
	return root + ":/" + encodeGraphPath(key)
}

// encodeGraphPath escapes each path segment for the :/ URL syntax while
// keeping slashes as separators.
func encodeGraphPath(key string) string {
	segments := strings.Split(strings.Trim(key, "/"), "/")
	for i, seg := range segments {
		segments[i] = url.PathEscape(seg)
	}
	return strings.Join(segments, "/")
}

func (c *onedriveConnector) graphError(resp *http.Response, op string) error {
	if op == "metadata" && resp.StatusCode == http.StatusNotFound {
		return ErrMissing
	}
	if op == "children" {
		switch resp.StatusCode {
		case 401, 403:
			return ErrDenied
		case 404:
			return ErrMissing
		case 400, 410:
			return ErrCategoryCursor
		case 429:
			return ErrCategoryQuota
		}
	}
	switch resp.StatusCode {
	case http.StatusTooManyRequests:
		return ErrCategoryQuota
	case http.StatusInsufficientStorage:
		return ErrPoolStorageFull
	}
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
	return fmt.Errorf("onedrive %s failed: status %d: %s", op, resp.StatusCode, strings.TrimSpace(string(body)))
}

func (c *onedriveConnector) get(ctx context.Context, client *http.Client, endpoint, op string, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return (err)
	}

	resp, err := client.Do(req)
	if err != nil {
		return (err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		return c.graphError(resp, op)
	}

	if out != nil {
		return (json.NewDecoder(resp.Body).Decode(out))
	}
	return nil
}

// lookup resolves one key to its Graph item via path addressing, filling the
// cache. Path addressing avoids the tree walk the gdrive connector needs.
func (c *onedriveConnector) lookup(ctx context.Context, client *http.Client, key string) (graphItem, bool, error) {
	if item, ok := c.cached(key); ok {
		return item, true, nil
	}

	var item graphItem
	if err := c.get(ctx, client, c.itemPath(key), "metadata", &item); err != nil {
		if errors.Is(err, ErrMissing) {
			return graphItem{}, false, nil
		}
		return graphItem{}, false, err
	}

	c.remember(key, item)
	return item, true, nil
}

// children lists one folder's direct children, filling the cache.
func (c *onedriveConnector) children(ctx context.Context, client *http.Client, dir string) ([]Object, error) {
	folder, ok, err := c.lookup(ctx, client, dir)
	if err != nil {
		return nil, err
	}
	if !ok || !folder.isFolder() {
		return nil, nil
	}

	endpoint := fmt.Sprintf("%s/drives/%s/items/%s/children?$select=id,name,size,file,folder,lastModifiedDateTime,parentReference&$top=200", graphAPI, c.driveID, folder.ID)

	var objects []Object
	for endpoint != "" {
		var page struct {
			Value    []graphItem `json:"value"`
			NextLink string      `json:"@odata.nextLink"`
		}
		if err := c.get(ctx, client, endpoint, "children", &page); err != nil {
			return nil, err
		}

		prefix := ""
		if dir != "" {
			prefix = dir
			if !strings.HasSuffix(prefix, "/") {
				prefix += "/"
			}
		}
		for _, item := range page.Value {
			key := prefix + item.Name
			c.remember(key, item)
			if !item.isFolder() {
				objects = append(objects, Object{
					Key:          key,
					Size:         item.Size,
					ETag:         item.ID,
					LastModified: item.LastModifiedDateTime,
				})
			}
		}
		endpoint = page.NextLink
	}

	return objects, nil
}

func (c *onedriveConnector) PutObject(ctx context.Context, key string, r io.Reader, size int64, contentType string) (Object, error) {
	client := c.client(ctx)

	dir := pathDir(key)
	parentID := c.rootItem
	if dir != "" {
		parent, err := c.ensureDir(ctx, client, dir)
		if err != nil {
			return Object{}, err
		}
		parentID = parent.ID
	}

	item := fmt.Sprintf("%s/drives/%s/items/%s:/%s:", graphAPI, c.driveID, parentID, url.PathEscape(baseName(key)))
	if size > onedriveMaxPut {
		return c.putLarge(ctx, client, item, key, r, size)
	}
	if size == 0 {
		r = http.NoBody
	}
	endpoint := item + "/content"

	req, err := http.NewRequestWithContext(ctx, http.MethodPut, endpoint, r)
	if err != nil {
		return Object{}, (err)
	}
	req.Header.Set("Content-Type", contentType)
	if size > 0 {
		req.ContentLength = size
	}

	resp, err := client.Do(req)
	if err != nil {
		return Object{}, (err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		return Object{}, c.graphError(resp, "upload")
	}

	return c.stored(key, resp)
}

func (c *onedriveConnector) stored(key string, resp *http.Response) (Object, error) {
	var item graphItem
	if err := json.NewDecoder(resp.Body).Decode(&item); err != nil {
		return Object{}, (err)
	}

	c.remember(key, item)
	return Object{Key: key, Size: item.Size, ETag: item.ID, LastModified: item.LastModifiedDateTime}, nil
}

// Graph takes at most 250 MB in one PUT. Session chunks go in order, below
// 60 MiB and in multiples of 320 KiB.
const (
	onedriveMaxPut = 250_000_000
	onedriveChunk  = 160 * 320 << 10
)

func (c *onedriveConnector) putLarge(ctx context.Context, client *http.Client, item, key string, r io.Reader, size int64) (Object, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, item+"/createUploadSession", strings.NewReader(`{"item":{"@microsoft.graph.conflictBehavior":"replace"}}`))
	if err != nil {
		return Object{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return Object{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return Object{}, c.graphError(resp, "createUploadSession")
	}
	var session struct {
		UploadURL string `json:"uploadUrl"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&session); err != nil {
		return Object{}, err
	}
	if u, err := url.Parse(session.UploadURL); err != nil || u.Scheme != "https" || u.Host == "" {
		return Object{}, errors.New("onedrive returned no upload URL")
	}
	// The URL is signed. Graph can refuse it together with a bearer token.
	plain := oauth2.NewClient(ctx, nil)
	for offset := int64(0); ; offset += onedriveChunk {
		n := min(onedriveChunk, size-offset)
		put, err := http.NewRequestWithContext(ctx, http.MethodPut, session.UploadURL, io.LimitReader(r, n))
		if err != nil {
			return Object{}, err
		}
		put.ContentLength = n
		put.Header.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", offset, offset+n-1, size))
		part, err := plain.Do(put)
		if err != nil {
			return Object{}, err
		}
		defer part.Body.Close()
		if part.StatusCode >= 300 {
			return Object{}, c.graphError(part, "upload chunk")
		}
		if offset+n == size {
			return c.stored(key, part)
		}
	}
}

// ensureDir resolves or creates each path segment (Graph conflictBehavior:
// replace on folders is invalid; "fail" + 409 handling is used).
func (c *onedriveConnector) ensureDir(ctx context.Context, client *http.Client, dir string) (graphItem, error) {
	segments := strings.Split(dir, "/")
	current := ""
	parentID := c.rootItem
	var last graphItem
	for _, seg := range segments {
		if seg == "" {
			continue
		}
		if current != "" {
			current += "/"
		}
		current += seg

		item, ok, err := c.lookup(ctx, client, current)
		if err != nil {
			return graphItem{}, err
		}
		if ok && !item.isFolder() {
			return graphItem{}, fmt.Errorf("onedrive: %s exists and is not a folder", current)
		}
		if !ok {
			payload, _ := json.Marshal(map[string]any{
				"name":                              seg,
				"folder":                            map[string]any{},
				"@microsoft.graph.conflictBehavior": "fail",
			})
			endpoint := fmt.Sprintf("%s/drives/%s/items/%s/children", graphAPI, c.driveID, parentID)
			req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, strings.NewReader(string(payload)))
			if err != nil {
				return graphItem{}, (err)
			}
			req.Header.Set("Content-Type", "application/json")

			resp, err := client.Do(req)
			if err != nil {
				return graphItem{}, (err)
			}
			defer resp.Body.Close()

			// 409 = already exists (concurrent create) — resolve by path.
			if resp.StatusCode == http.StatusConflict {
				fresh, found, err := c.lookup(ctx, client, current)
				if err != nil {
					return graphItem{}, err
				}
				if !found {
					return graphItem{}, fmt.Errorf("onedrive: folder %s vanished during create", current)
				}
				item = fresh
			} else if resp.StatusCode >= 300 {
				return graphItem{}, c.graphError(resp, "create folder")
			} else {
				if err := json.NewDecoder(resp.Body).Decode(&item); err != nil {
					return graphItem{}, (err)
				}
				c.remember(current, item)
			}
		}
		parentID, last = item.ID, item
	}
	return last, nil
}

func (c *onedriveConnector) GetObject(ctx context.Context, key string) (io.ReadCloser, Object, error) {
	client := c.client(ctx)

	c.forget(key) // the size below must belong to these bytes
	item, ok, err := c.lookup(ctx, client, key)
	if err != nil {
		return nil, Object{}, err
	}
	if !ok || item.isFolder() {
		return nil, Object{}, errNotFound(key)
	}

	// Download via the path-addressed content endpoint; Graph 302s to the
	// pre-authenticated CDN URL and the http client follows it.
	endpoint := c.itemPath(key) + ":/content"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, Object{}, (err)
	}

	resp, err := client.Do(req)
	if err != nil {
		return nil, Object{}, (err)
	}

	if resp.StatusCode >= 300 {
		defer resp.Body.Close()
		return nil, Object{}, c.graphError(resp, "download")
	}

	return resp.Body, Object{Key: key, Size: item.Size, ETag: item.ID, LastModified: item.LastModifiedDateTime}, nil
}

func (c *onedriveConnector) StatObject(ctx context.Context, key string) (Object, error) {
	client := c.client(ctx)

	item, ok, err := c.lookup(ctx, client, key)
	if err != nil {
		return Object{}, err
	}
	if !ok || item.isFolder() {
		return Object{}, errNotFound(key)
	}

	return Object{Key: key, Size: item.Size, ETag: item.ID, LastModified: item.LastModifiedDateTime}, nil
}

func (c *onedriveConnector) DeleteObject(ctx context.Context, key string) error {
	client := c.client(ctx)

	// Never trust the cache: the path may hold something else by now. Unlike
	// lookup, report an outage as an error and not as a missing file.
	var item graphItem
	if err := c.get(ctx, client, c.itemPath(key), "metadata", &item); err != nil {
		if errors.Is(err, ErrMissing) {
			c.forget(key)
			return errNotFound(key)
		}
		return err
	}
	if item.ID == "" {
		return errors.New("onedrive returned no item id")
	}
	// "blob:" and "/" are path syntax to Graph and can name another item.
	if item.ID == c.rootItem || IsVirtualBlob(item.Name) && !IsVirtualBlob(key) {
		return ErrVirtualBlob
	}
	if item.isFolder() {
		if err := c.refuseBlobFolder(ctx, client, item.ID); err != nil {
			return err
		}
	}

	endpoint := fmt.Sprintf("%s/drives/%s/items/%s", graphAPI, c.driveID, item.ID)
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, endpoint, nil)
	if err != nil {
		return (err)
	}

	resp, err := client.Do(req)
	if err != nil {
		return (err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 && resp.StatusCode != http.StatusNotFound {
		return c.graphError(resp, "delete")
	}

	c.forget(key)
	return nil
}

func (c *onedriveConnector) ListObjects(ctx context.Context, prefix, delimiter, continuationToken string, maxKeys int) (ListPage, error) {
	if delimiter == "/" {
		return c.categoryPage(ctx, prefix, continuationToken)
	}
	if delimiter != "" {
		return ListPage{}, ErrNotSupported
	}

	client := c.client(ctx)

	// Continuation: @odata.nextLink from the previous page was wrapped into
	// the token by encodeGraphContinuation.
	if continuationToken != "" {
		nextLink, err := decodeGraphContinuation(continuationToken)
		if err != nil {
			return ListPage{}, err
		}

		var page struct {
			Value    []graphItem `json:"value"`
			NextLink string      `json:"@odata.nextLink"`
		}
		if err := c.get(ctx, client, nextLink, "children", &page); err != nil {
			return ListPage{}, err
		}

		pageResult := ListPage{}
		for _, item := range page.Value {
			c.remember(item.Name, item)
			if !item.isFolder() {
				pageResult.Objects = append(pageResult.Objects, Object{
					Key:          item.Name,
					Size:         item.Size,
					ETag:         item.ID,
					LastModified: item.LastModifiedDateTime,
				})
			}
		}
		pageResult.IsTruncated = page.NextLink != ""
		if page.NextLink != "" {
			pageResult.NextContinuationToken = encodeGraphContinuation(page.NextLink)
		}
		return pageResult, nil
	}

	dir := strings.TrimSuffix(prefix, "/")
	objects, err := c.children(ctx, client, dir)
	if err != nil {
		return ListPage{}, err
	}

	// Full-folder listing with $top=200 pages through everything; S3
	// callers expect at most maxKeys — truncate client-side. Cross-page
	// continuation for bounded listings needs the mid-folder nextLink, which
	// children() does not currently surface.
	if maxKeys > 0 && len(objects) > maxKeys {
		objects = objects[:maxKeys]
	}
	return ListPage{Objects: objects}, nil
}

func encodeGraphContinuation(nextLink string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(nextLink))
}

// graphURLAllowed constrains decoded continuation/upload URLs to Microsoft
// Graph: the token is client-supplied (uploadId / continuation-token query
// params) and every request through the oauth2 client carries the connected
// account's bearer token, so any other host would exfiltrate the credential.
func graphURLAllowed(raw string) error {
	u, err := url.Parse(raw)
	if err != nil {
		return fmt.Errorf("invalid continuation url: %w", err)
	}
	if u.Scheme != "https" || u.Host == "" {
		return fmt.Errorf("invalid continuation url: %q", raw)
	}
	host := strings.ToLower(u.Hostname())
	if host == "graph.microsoft.com" ||
		strings.HasSuffix(host, ".microsoft.com") ||
		strings.HasSuffix(host, ".sharepoint.com") {
		return nil
	}
	return fmt.Errorf("continuation url host %q is not a Graph endpoint", host)
}

func decodeGraphContinuation(token string) (string, error) {
	raw, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil {
		return "", err
	}
	nextLink := string(raw)
	if err := graphURLAllowed(nextLink); err != nil {
		return "", err
	}
	return nextLink, nil
}

// --- path cache ---

func (c *onedriveConnector) expirePaths() {
	c.mu.Lock()
	defer c.mu.Unlock()
	expire(c.paths, &c.pathsAt)
}

func (c *onedriveConnector) cached(key string) (graphItem, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	item, ok := c.paths[key]
	return item, ok
}

func (c *onedriveConnector) remember(key string, item graphItem) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.paths[key] = item
}

func (c *onedriveConnector) forget(key string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	delete(c.paths, key)
}

// compile-time interface check.
var _ Connector = (*onedriveConnector)(nil)
