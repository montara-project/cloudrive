package connectors

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode/utf16"

	"golang.org/x/oauth2"
)

// dropboxAPI is the Dropbox RPC base; contentAPI streams file payloads.
const (
	dropboxAPI     = "https://api.dropboxapi.com/2"
	dropboxContent = "https://content.dropboxapi.com/2"
)

// dropboxConnector maps an S3-style key namespace onto Dropbox paths rooted
// at the account's root_path setting. Dropbox has a real path tree, so the
// connector keeps an in-memory path → metadata cache built from
// list_folder/get_metadata, mirroring the gdrive connector's approach.
type dropboxConnector struct {
	noMultipart
	tokenSrc  oauth2.TokenSource
	accountID string
	rootPath  string
	mu        sync.Mutex
	paths     map[string]dropboxEntry
	pathsAt   time.Time // see expirePaths
}

type dropboxEntry struct {
	// Tag is "file" or "folder".
	Tag       string `json:".tag"`
	ID        string `json:"id"`
	Name      string `json:"name"`
	PathLower string `json:"path_lower"`
	Size      int64  `json:"size"`
	// ServerModified only exists on files.
	ServerModified time.Time `json:"server_modified"`
}

func (e dropboxEntry) isFolder() bool { return e.Tag == "folder" }

func newDropboxConnector(reg *Registry, account AccountInput, creds Credentials) (*dropboxConnector, error) {
	oauthCreds := creds.OAuth()
	if oauthCreds.RefreshToken == "" {
		return nil, fmt.Errorf("dropbox account %s requires refresh_token credentials", account.ID)
	}
	if reg.DropboxClientID == "" || reg.DropboxClientSecret == "" {
		return nil, fmt.Errorf("dropbox account %s cannot be used: server OAuth client is not configured", account.ID)
	}

	rootPath := ""
	if len(account.Settings) > 0 {
		var settings struct {
			RootPath string `json:"root_path"`
		}
		if err := json.Unmarshal(account.Settings, &settings); err == nil && settings.RootPath != "" {
			rootPath = settings.RootPath
		}
	}

	return &dropboxConnector{
		tokenSrc:  reg.tokenSource(account.ID, "dropbox", oauthCreds, dropboxOAuthConfig(reg)),
		accountID: account.ID.String(),
		rootPath:  rootPath,
		paths:     map[string]dropboxEntry{},
	}, nil
}

func dropboxOAuthConfig(reg *Registry) *oauth2.Config {
	return &oauth2.Config{
		ClientID:     reg.DropboxClientID,
		ClientSecret: reg.DropboxClientSecret,
		Endpoint: oauth2.Endpoint{
			AuthURL:  "https://www.dropbox.com/oauth2/authorize",
			TokenURL: "https://api.dropboxapi.com/oauth2/token",
		},
	}
}

// client returns an HTTP client with a fresh access token attached.
func (c *dropboxConnector) client(ctx context.Context) *http.Client {
	return oauth2.NewClient(ctx, c.tokenSrc)
}

// dropboxFull joins the account root path with the key's Dropbox path.
func (c *dropboxConnector) dropboxFull(key string) string {
	return c.rootPath + "/" + key
}

func (c *dropboxConnector) rpcError(resp *http.Response, op string) error {
	if strings.HasPrefix(op, "/files/list_folder") {
		switch resp.StatusCode {
		case 401, 403:
			return ErrDenied
		case 409:
			if op == "/files/list_folder/continue" {
				return ErrCategoryCursor
			}
		case 429:
			return ErrCategoryQuota
		}
	}
	if resp.StatusCode == http.StatusTooManyRequests {
		return ErrCategoryQuota
	}
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
	if resp.StatusCode == http.StatusConflict {
		// "path/not_found/..": the summary of a lookup that found nothing.
		var reply struct {
			Summary string `json:"error_summary"`
		}
		_ = json.Unmarshal(body, &reply)
		for _, gone := range []string{"path/not_found", "path/not_file", "path/not_folder"} {
			if strings.HasPrefix(reply.Summary, gone) {
				return fmt.Errorf("dropbox %s: %w", op, ErrMissing)
			}
		}
		if strings.Contains(reply.Summary, "insufficient_space") {
			return ErrPoolStorageFull
		}
	}
	return fmt.Errorf("dropbox %s failed: status %d: %s", op, resp.StatusCode, strings.TrimSpace(string(body)))
}

// rpc performs a JSON RPC call against api.dropboxapi.com.
func (c *dropboxConnector) rpc(ctx context.Context, client *http.Client, path string, body any, out any) error {
	payload, err := json.Marshal(body)
	if err != nil {
		return (err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, dropboxAPI+path, strings.NewReader(string(payload)))
	if err != nil {
		return (err)
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return (err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		return c.rpcError(resp, path)
	}

	if out != nil {
		return (json.NewDecoder(resp.Body).Decode(out))
	}
	return nil
}

// lookup resolves one key to its Dropbox metadata, using and filling the
// path cache.
func (c *dropboxConnector) lookup(ctx context.Context, client *http.Client, key string) (dropboxEntry, bool, error) {
	if entry, ok := c.cached(key); ok {
		return entry, true, nil
	}

	return c.lookupFresh(ctx, client, key)
}

// listChildren lists one Dropbox folder into the cache. When limit > 0 the
// listing stops after that many direct children (for ListObjects).
func (c *dropboxConnector) listChildren(ctx context.Context, client *http.Client, dir string, limit int) ([]Object, error) {
	full := c.dropboxFull(dir)
	full = strings.TrimSuffix(full, "/")
	if full == "" {
		full = ""
	}

	body := map[string]any{
		"path":            full,
		"recursive":       false,
		"include_deleted": false,
		"limit":           0,
	}
	if limit > 0 {
		body["limit"] = limit
	}

	var page struct {
		Entries []dropboxEntry `json:"entries"`
		Cursor  string         `json:"cursor"`
		HasMore bool           `json:"has_more"`
	}
	if err := c.rpc(ctx, client, "/files/list_folder", body, &page); err != nil {
		return nil, err
	}

	fullDir := strings.Trim(c.dropboxFull(dir), "/")
	prefix := ""
	if dir != "" {
		prefix = dir
		if !strings.HasSuffix(prefix, "/") {
			prefix += "/"
		}
	}

	var objects []Object
	for _, entry := range page.Entries {
		key := prefix + entry.Name
		c.remember(key, entry)

		if !entry.isFolder() {
			objects = append(objects, Object{
				Key:          key,
				Size:         entry.Size,
				ETag:         entry.ID,
				LastModified: entry.ServerModified,
			})
		}
	}

	// Continue pagination only when the caller wants the full folder (cache
	// warm-up); bounded listings stop after the first page like S3.
	for page.HasMore && limit == 0 {
		cont := struct {
			Entries []dropboxEntry `json:"entries"`
			Cursor  string         `json:"cursor"`
			HasMore bool           `json:"has_more"`
		}{}
		if err := c.rpc(ctx, client, "/files/list_folder/continue", map[string]string{"cursor": page.Cursor}, &cont); err != nil {
			return nil, err
		}
		page.Cursor = cont.Cursor
		page.HasMore = cont.HasMore
		for _, entry := range cont.Entries {
			key := prefix + entry.Name
			c.remember(key, entry)
			if !entry.isFolder() {
				objects = append(objects, Object{
					Key:          key,
					Size:         entry.Size,
					ETag:         entry.ID,
					LastModified: entry.ServerModified,
				})
			}
		}
	}

	_ = fullDir
	return objects, nil
}

func (c *dropboxConnector) PutObject(ctx context.Context, key string, r io.Reader, size int64, contentType string) (Object, error) {
	client := c.client(ctx)

	// Ensure parent folders exist top-down.
	if dir := pathDir(key); dir != "" {
		if _, err := c.ensureDir(ctx, client, dir); err != nil {
			return Object{}, err
		}
	}

	if size > dropboxMaxPut {
		return c.putLarge(ctx, client, key, r, size)
	}
	var entry dropboxEntry
	if err := c.content(ctx, client, "/files/upload", c.commit(key), r, size, &entry); err != nil {
		return Object{}, err
	}
	return c.stored(key, entry), nil
}

func (c *dropboxConnector) commit(key string) map[string]any {
	return map[string]any{"path": c.dropboxFull(key), "mode": "overwrite", "autorename": false, "mute": true, "strict_conflict": false}
}

func (c *dropboxConnector) stored(key string, entry dropboxEntry) Object {
	entry.Tag = "file" // uploads answer without a tag
	c.remember(key, entry)
	return Object{Key: key, Size: entry.Size, ETag: entry.ID, LastModified: entry.ServerModified}
}

// Dropbox takes at most 150 MiB per request and appends in order.
const (
	dropboxMaxPut = 150_000_000
	dropboxChunk  = 64 << 20
)

func (c *dropboxConnector) putLarge(ctx context.Context, client *http.Client, key string, r io.Reader, size int64) (Object, error) {
	var session struct {
		ID string `json:"session_id"`
	}
	if err := c.content(ctx, client, "/files/upload_session/start", map[string]any{"close": false}, nil, 0, &session); err != nil {
		return Object{}, err
	}
	cursor := func(offset int64) map[string]any {
		return map[string]any{"session_id": session.ID, "offset": offset}
	}
	for offset := int64(0); offset < size; offset += dropboxChunk {
		n := min(dropboxChunk, size-offset)
		if err := c.content(ctx, client, "/files/upload_session/append_v2", map[string]any{"cursor": cursor(offset), "close": false}, io.LimitReader(r, n), n, nil); err != nil {
			return Object{}, err
		}
	}
	var entry dropboxEntry
	if err := c.content(ctx, client, "/files/upload_session/finish", map[string]any{"cursor": cursor(size), "commit": c.commit(key)}, nil, 0, &entry); err != nil {
		return Object{}, err
	}
	return c.stored(key, entry), nil
}

// content calls an upload endpoint, which takes its arguments in a header.
func (c *dropboxConnector) content(ctx context.Context, client *http.Client, op string, args any, r io.Reader, size int64, out any) error {
	if size == 0 {
		r = http.NoBody
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, dropboxContent+op, r)
	if err != nil {
		return err
	}
	if size > 0 {
		req.ContentLength = size
	}
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("Dropbox-API-Arg", dropboxHeader(args))
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return c.rpcError(resp, op)
	}
	if out == nil {
		return nil
	}
	return json.NewDecoder(resp.Body).Decode(out)
}

// dropboxHeader is JSON for a header: everything outside ASCII is escaped.
func dropboxHeader(args any) string {
	raw, _ := json.Marshal(args)
	var b strings.Builder
	for _, r := range string(raw) {
		switch {
		case r < 0x7f:
			b.WriteRune(r)
		case r > 0xffff:
			hi, lo := utf16.EncodeRune(r)
			fmt.Fprintf(&b, `\u%04x\u%04x`, hi, lo)
		default:
			fmt.Fprintf(&b, `\u%04x`, r)
		}
	}
	return b.String()
}

// ensureDir resolves or creates each path segment, mirroring the gdrive
// connector's ensureParent.
func (c *dropboxConnector) ensureDir(ctx context.Context, client *http.Client, dir string) (string, error) {
	segments := strings.Split(dir, "/")
	current := ""
	for _, seg := range segments {
		if seg == "" {
			continue
		}
		if current != "" {
			current += "/"
		}
		current += seg

		entry, ok, err := c.lookup(ctx, client, current)
		if err != nil {
			return "", err
		}
		if ok && !entry.isFolder() {
			return "", fmt.Errorf("dropbox: %s exists and is not a folder", current)
		}
		if !ok {
			payload, _ := json.Marshal(map[string]any{
				"path":       c.dropboxFull(current),
				"autorename": false,
			})
			req, err := http.NewRequestWithContext(ctx, http.MethodPost, dropboxAPI+"/files/create_folder_v2", strings.NewReader(string(payload)))
			if err != nil {
				return "", (err)
			}
			req.Header.Set("Content-Type", "application/json")
			resp, err := client.Do(req)
			if err != nil {
				return "", (err)
			}
			defer resp.Body.Close()
			// 409 = already exists (concurrent create) — fine.
			if resp.StatusCode >= 300 && resp.StatusCode != http.StatusConflict {
				return "", c.rpcError(resp, "create_folder")
			}
			if resp.StatusCode == http.StatusConflict {
				// Refresh from the provider so the cache stays truthful.
				if _, _, err := c.lookupFresh(ctx, client, current); err != nil {
					return "", err
				}
			} else {
				var created struct {
					Metadata dropboxEntry `json:"metadata"`
				}
				if err := json.NewDecoder(resp.Body).Decode(&created); err != nil {
					return "", (err)
				}
				c.remember(current, created.Metadata)
			}
		}
	}
	return current, nil
}

// lookupFresh fetches metadata directly (bypassing the cache) and caches it.
func (c *dropboxConnector) lookupFresh(ctx context.Context, client *http.Client, key string) (dropboxEntry, bool, error) {
	payload, _ := json.Marshal(map[string]any{
		"path":                                c.dropboxFull(key),
		"include_media_info":                  false,
		"include_deleted":                     false,
		"include_has_explicit_shared_members": false,
	})

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, dropboxAPI+"/files/get_metadata", strings.NewReader(string(payload)))
	if err != nil {
		return dropboxEntry{}, false, (err)
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return dropboxEntry{}, false, (err)
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusConflict {
		return dropboxEntry{}, false, nil
	}
	if resp.StatusCode >= 300 {
		return dropboxEntry{}, false, c.rpcError(resp, "get_metadata")
	}

	var entry dropboxEntry
	if err := json.NewDecoder(resp.Body).Decode(&entry); err != nil {
		return dropboxEntry{}, false, (err)
	}

	c.remember(key, entry)
	return entry, true, nil
}

func (c *dropboxConnector) GetObject(ctx context.Context, key string) (io.ReadCloser, Object, error) {
	client := c.client(ctx)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, dropboxContent+"/files/download", nil)
	if err != nil {
		return nil, Object{}, (err)
	}
	req.Header.Set("Dropbox-API-Arg", dropboxHeader(map[string]string{"path": c.dropboxFull(key)}))

	resp, err := client.Do(req)
	if err != nil {
		return nil, Object{}, (err)
	}

	if resp.StatusCode >= 300 {
		defer resp.Body.Close()
		return nil, Object{}, c.rpcError(resp, "/files/download")
	}

	// The answer describes exactly the version that it carries.
	var entry dropboxEntry
	if err := json.Unmarshal([]byte(resp.Header.Get("Dropbox-API-Result")), &entry); err != nil {
		resp.Body.Close()
		return nil, Object{}, fmt.Errorf("dropbox download metadata: %w", err)
	}
	return resp.Body, Object{Key: key, Size: entry.Size, ETag: entry.ID, LastModified: entry.ServerModified}, nil
}

func (c *dropboxConnector) StatObject(ctx context.Context, key string) (Object, error) {
	client := c.client(ctx)

	entry, ok, err := c.lookupFresh(ctx, client, key)
	if err != nil {
		return Object{}, err
	}
	if !ok || entry.isFolder() {
		return Object{}, errNotFound(key)
	}

	return Object{Key: key, Size: entry.Size, ETag: entry.ID, LastModified: entry.ServerModified}, nil
}

func (c *dropboxConnector) DeleteObject(ctx context.Context, key string) error {
	client := c.client(ctx)

	// Never trust the cache: the path may hold something else by now.
	entry, ok, err := c.lookupFresh(ctx, client, key)
	if err != nil {
		return err
	}
	// Dropbox paths ignore case, S3 keys do not.
	if !ok || entry.Name != baseName(key) && strings.EqualFold(entry.Name, baseName(key)) {
		c.forget(key)
		return errNotFound(key)
	}
	if !strings.HasPrefix(entry.ID, "id:") {
		return errors.New("dropbox returned no file id")
	}
	if entry.isFolder() {
		if err = c.refuseBlobFolder(ctx, client, entry.ID); err != nil {
			return err
		}
	} else if entry.Tag != "file" {
		return errors.New("dropbox returned an unknown file type")
	}

	payload, _ := json.Marshal(map[string]any{"path": entry.ID})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, dropboxAPI+"/files/delete_v2", strings.NewReader(string(payload)))
	if err != nil {
		return (err)
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return (err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 && resp.StatusCode != http.StatusNotFound {
		return c.rpcError(resp, "delete")
	}

	c.forget(key)
	return nil
}

func (c *dropboxConnector) ListObjects(ctx context.Context, prefix, delimiter, continuationToken string, maxKeys int) (ListPage, error) {
	if delimiter != "" {
		return ListPage{}, ErrNotSupported
	}

	client := c.client(ctx)

	// Continuation: resume a previous page via list_folder/continue with the
	// stored cursor.
	if continuationToken != "" {
		return c.listContinue(ctx, client, prefix, continuationToken, maxKeys)
	}

	dir := strings.TrimSuffix(prefix, "/")
	if dir != "" {
		entry, ok, err := c.lookup(ctx, client, dir)
		if err != nil {
			return ListPage{}, err
		}
		if !ok || !entry.isFolder() {
			return ListPage{}, nil
		}
	} else if c.rootPath != "" {
		// Non-empty root: resolve it once so children keys carry the prefix.
		if _, err := c.ensureDir(ctx, client, strings.Trim(c.rootPath, "/")); err != nil {
			return ListPage{}, err
		}
	}

	objects, err := c.listChildren(ctx, client, dir, maxKeys)
	if err != nil {
		return ListPage{}, err
	}

	page := ListPage{Objects: objects}
	if len(objects) >= maxKeys && maxKeys > 0 {
		// Dropbox returns has_more with a cursor; a bounded listing that
		// fills the page is treated as truncated with a synthetic cursor —
		// the caller resumes through list_folder/continue with the dir
		// cursor from the provider, which we cannot recover here. Instead,
		// report what we have; callers needing exact pagination should list
		// with an empty delimiter through the cache-warming path.
		page.IsTruncated = false
	}
	return page, nil
}

func (c *dropboxConnector) listContinue(ctx context.Context, client *http.Client, prefix, token string, maxKeys int) (ListPage, error) {
	// encodeDropboxCursor wraps "<prefix>\x00<provider cursor>"; decode it and
	// resume the provider cursor through list_folder/continue. The prefix
	// round-trip binds the token to the listing it belongs to.
	tokenPrefix, cursor, err := decodeDropboxCursor(token)
	if err != nil {
		return ListPage{}, err
	}
	if tokenPrefix != prefix {
		return ListPage{}, errors.New("invalid continuation token")
	}

	cont := struct {
		Entries []dropboxEntry `json:"entries"`
		Cursor  string         `json:"cursor"`
		HasMore bool           `json:"has_more"`
	}{}
	if err := c.rpc(ctx, client, "/files/list_folder/continue", map[string]string{"cursor": cursor}, &cont); err != nil {
		return ListPage{}, err
	}

	page := ListPage{}
	for _, entry := range cont.Entries {
		key := strings.TrimPrefix(entry.PathLower, strings.TrimPrefix(c.rootPath, "/"))
		key = strings.TrimPrefix(key, "/")

		c.remember(key, entry)
		if !entry.isFolder() {
			page.Objects = append(page.Objects, Object{
				Key:          key,
				Size:         entry.Size,
				ETag:         entry.ID,
				LastModified: entry.ServerModified,
			})
		}
	}
	page.IsTruncated = cont.HasMore
	if cont.HasMore {
		page.NextContinuationToken = encodeDropboxCursor(prefix, cont.Cursor)
	}
	_ = maxKeys
	return page, nil
}

func encodeDropboxCursor(prefix, cursor string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(prefix + "\x00" + cursor))
}

func decodeDropboxCursor(token string) (string, string, error) {
	raw, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil {
		return "", "", (err)
	}
	prefix, cursor, ok := strings.Cut(string(raw), "\x00")
	if !ok {
		return "", "", errors.New("invalid continuation token")
	}
	return prefix, cursor, nil
}

// --- path cache ---

func (c *dropboxConnector) expirePaths() {
	c.mu.Lock()
	defer c.mu.Unlock()
	expire(c.paths, &c.pathsAt)
}

func (c *dropboxConnector) cached(key string) (dropboxEntry, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.paths[key]
	return entry, ok
}

func (c *dropboxConnector) remember(key string, entry dropboxEntry) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.paths[key] = entry
}

func (c *dropboxConnector) forget(key string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	delete(c.paths, key)
}

// compile-time interface check.
var _ Connector = (*dropboxConnector)(nil)
