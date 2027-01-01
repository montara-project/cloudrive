package connectors

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"golang.org/x/oauth2"
	"golang.org/x/oauth2/google"
)

func errNotFound(key string) error {
	return fmt.Errorf("%w: %s", ErrMissing, key)
}

// driveQuote renders a Drive query string literal: the Drive grammar quotes
// values with single quotes and escapes embedded quotes with a backslash —
// not with Go's %q double-quote syntax.
func driveQuote(v string) string {
	return "'" + strings.ReplaceAll(strings.ReplaceAll(v, `\`, `\\`), `'`, `\'`) + "'"
}

// Google Drive REST endpoint.
const driveAPI = "https://www.googleapis.com/drive/v3"

// gdriveConnector maps an S3-style key namespace onto a flat Google Drive
// folder: the key "a/b/c.txt" becomes the file "a/b/c.txt" inside the folder
// identified by the account's root_folder_id setting. Drive has no real path
// tree, so the connector keeps an in-memory path → file-id cache built lazily
// from Drive's name-based search.
type gdriveConnector struct {
	noMultipart
	reg           *Registry
	accountID     string
	rootFolder    string // Drive folder id acting as the bucket root
	tokenSrc      oauth2.TokenSource
	categoryScope [32]byte
	fullDrive     bool

	edit    sync.Mutex
	uploads map[string]driveReservation // guarded by edit
	folders sync.Mutex                  // one folder creation at a time
	mu      sync.Mutex
	paths   map[string]driveFile // key → resolved file/folder
	pathsAt time.Time            // see expirePaths
}

type driveFile struct {
	ShortcutDetails  struct{ TargetID, TargetMimeType, TargetResourceKey string }
	SharedWithMeTime string
	OwnedByMe        bool // untagged, so categoryFile can replace it
	ResourceKey      string
	DriveID          string
	Capabilities     struct{ CanDownload, CanListChildren *bool }

	Owners []struct {
		DisplayName string `json:"displayName"`
	} `json:"owners"`
	Starred  bool      `json:"starred"`
	Parents  []string  `json:"parents"`
	Trashed  bool      `json:"trashed"`
	ID       string    `json:"id"`
	Name     string    `json:"name"`
	MimeType string    `json:"mimeType"`
	Size     int64     `json:"size,string,omitempty"`
	ModTime  time.Time `json:"modifiedTime,omitempty"`
}

func newGoogleDriveConnector(reg *Registry, account AccountInput, creds Credentials) (*gdriveConnector, error) {
	refreshToken := creds.string("refresh_token")
	if refreshToken == "" {
		return nil, fmt.Errorf("google_drive account %s requires refresh_token credentials", account.ID)
	}
	if reg.GoogleClientID == "" || reg.GoogleClientSecret == "" {
		return nil, fmt.Errorf("google_drive account %s cannot be used: server OAuth client is not configured", account.ID)
	}

	rootFolder, err := googleRoot(account.Settings)
	if err != nil {
		return nil, err
	}

	conf := &oauth2.Config{
		ClientID:     reg.GoogleClientID,
		ClientSecret: reg.GoogleClientSecret,
		Endpoint:     google.Endpoint,
	}

	return &gdriveConnector{
		reg:           reg,
		accountID:     account.ID.String(),
		rootFolder:    rootFolder,
		categoryScope: categoryScope(reg, account, creds),
		fullDrive:     slices.Contains(strings.Fields(creds.string("scope")), "https://www.googleapis.com/auth/drive"),
		tokenSrc:      reg.tokenSource(account.ID, "google_drive", creds.OAuth(), conf),
		paths:         map[string]driveFile{},
	}, nil
}

// client returns an HTTP client with a fresh access token attached.
func (c *gdriveConnector) client(ctx context.Context) (*http.Client, error) {
	client := oauth2.NewClient(ctx, c.tokenSrc)
	return client, nil
}

var ErrGoogleQuota = fmt.Errorf("Google Drive quota exceeded")

func (c *gdriveConnector) driveError(resp *http.Response, op string) error {
	switch resp.StatusCode {
	case 429:
		return ErrGoogleQuota
	case 403:
		var payload struct {
			Error struct{ Errors []struct{ Reason string } }
		}
		_ = json.NewDecoder(io.LimitReader(resp.Body, 8192)).Decode(&payload)
		denied := ErrDenied
		for _, e := range payload.Error.Errors {
			switch e.Reason {
			case "authError", "invalidCredentials", "insufficientPermissions":
				if op == "category" {
					denied = ErrGoogleAccountDenied
				}
			case "rateLimitExceeded", "userRateLimitExceeded", "storageQuotaExceeded", "dailyLimitExceeded", "quotaExceeded", "downloadQuotaExceeded":
				return ErrGoogleQuota
			}
		}
		return denied
	case 401:
		return ErrDenied
	case 404:
		return ErrMissing
	case 409:
		return ErrCollision
	}
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
	return fmt.Errorf("drive %s failed: status %d: %s", op, resp.StatusCode, strings.TrimSpace(string(body)))
}

// resolve resolves a key by walking its full directory path under the root
// folder — never creating anything — and returns the file entry for the key
// itself. Object reads, stats, and deletes must go through this instead of a
// basename-only lookup under the root: otherwise "a/report.txt" would match
// a root-level "report.txt" and reads/deletes would hit the wrong file.
func (c *gdriveConnector) resolve(ctx context.Context, client *http.Client, key string) (driveFile, bool, error) {
	if file, ok := c.cached(key); ok {
		return file, true, nil
	}

	segments := strings.Split(strings.Trim(key, "/"), "/")
	if len(segments) == 0 || segments[len(segments)-1] == "" {
		return driveFile{}, false, nil
	}

	parent := c.rootFolder
	current := ""
	for _, seg := range segments[:len(segments)-1] {
		if seg == "" {
			continue
		}
		if current != "" {
			current += "/"
		}
		current += seg

		folder, ok, err := c.lookup(ctx, client, current, parent)
		if err != nil {
			return driveFile{}, false, err
		}
		if !ok || folder.MimeType != folderMime {
			return driveFile{}, false, nil
		}
		parent = folder.ID
	}

	return c.lookup(ctx, client, key, parent)
}

// PutObject streams metadata and content as multipart/related.
func (c *gdriveConnector) PutObject(ctx context.Context, key string, r io.Reader, size int64, contentType string) (Object, error) {
	client, err := c.client(ctx)
	if err != nil {
		return Object{}, err
	}

	parentID, err := c.ensureParent(ctx, client, key)
	if err != nil {
		return Object{}, err
	}
	if IsVirtualBlob(key) { // the name is new
		return c.upload(ctx, client, key, parentID, r, size, contentType)
	}

	// Two writers of a new key would create two files with that name.
	c.edit.Lock()
	if _, busy := c.uploads[key]; busy {
		c.edit.Unlock()
		return Object{}, ErrCollision
	}
	if c.uploads == nil {
		c.uploads = make(map[string]driveReservation)
	}
	c.uploads[key] = driveReservation{}
	c.edit.Unlock()
	defer func() { c.edit.Lock(); delete(c.uploads, key); c.edit.Unlock() }()

	if err := c.recheck(ctx, key); err != nil {
		return Object{}, err
	}
	file, exists, err := c.lookup(ctx, client, key, parentID)
	if err != nil {
		return Object{}, err
	}
	if !exists {
		return c.upload(ctx, client, key, parentID, r, size, contentType)
	}
	if googleOnly(file.MimeType) {
		return Object{}, ErrCollision
	}
	if size == 0 {
		r = http.NoBody
	}
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	if err := c.replaceMedia(ctx, client, file.ID, DriveOperation{Body: r, Size: size, ContentType: contentType}); err != nil {
		return Object{}, err
	}
	if err := c.readMetadata(ctx, client, file.ID, url.Values{"fields": {driveFileFields}}, &file); err != nil {
		return Object{}, err
	}
	c.remember(key, file)
	return Object{ID: file.ID, Key: key, Size: file.Size, ETag: file.ID, LastModified: file.ModTime}, nil
}

const driveFileFields = "id,name,mimeType,size,modifiedTime,trashed,parents"

// recheck drops a cached file that is no longer at its key. It asks by ID,
// because Google's search lags behind writes.
func (c *gdriveConnector) recheck(ctx context.Context, key string) error {
	known, ok := c.cached(key)
	if !ok {
		return nil
	}
	client, err := c.client(ctx)
	if err != nil {
		return err
	}
	var now driveFile
	err = c.readMetadata(ctx, client, known.ID, url.Values{"fields": {driveFileFields}}, &now)
	if err != nil && !errors.Is(err, ErrMissing) {
		return err
	}
	parent, found := driveFile{ID: c.rootFolder}, true
	if dir := pathDir(key); dir != "" {
		parent, found = c.cached(dir)
	}
	// Google never names the parent "root", so there only the name is compared.
	if err != nil || now.Trashed || now.Name != baseName(key) || !found || parent.ID != "root" && !slices.Contains(now.Parents, parent.ID) {
		c.forget(key)
	}
	return nil
}

func (c *gdriveConnector) upload(ctx context.Context, client *http.Client, key, parentID string, r io.Reader, size int64, contentType string) (Object, error) {
	meta, _ := json.Marshal(map[string]any{"name": baseName(key), "parents": []string{parentID}})
	boundary, err := newUploadID()
	if err != nil {
		return Object{}, err
	}
	if contentType == "" || strings.ContainsAny(contentType, "\r\n") {
		contentType = "application/octet-stream"
	}
	head := fmt.Sprintf("--%s\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n%s\r\n--%s\r\nContent-Type: %s\r\n\r\n", boundary, meta, boundary, contentType)
	tail := "\r\n--" + boundary + "--\r\n"
	body := io.MultiReader(strings.NewReader(head), r, strings.NewReader(tail))
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime", body)
	if err != nil {
		return Object{}, err
	}
	if size >= 0 {
		req.ContentLength = int64(len(head)+len(tail)) + size
	}
	req.Header.Set("Content-Type", "multipart/related; boundary="+boundary)
	resp, err := client.Do(req)
	if err != nil {
		return Object{}, (err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		return Object{}, c.driveError(resp, "upload")
	}

	var file driveFile
	if err := json.NewDecoder(resp.Body).Decode(&file); err != nil {
		return Object{}, (err)
	}

	c.remember(key, file)

	return Object{ID: file.ID, Key: key, Size: file.Size, ETag: file.ID, LastModified: file.ModTime}, nil
}

// resolve walks the key's path segments, creating missing folders, and
// returns the id of the immediate parent folder.
func (c *gdriveConnector) ensureParent(ctx context.Context, client *http.Client, key string) (string, error) {
	c.folders.Lock()
	defer c.folders.Unlock()
	segments := strings.Split(pathDir(key), "/")
	parent := c.rootFolder

	current := ""
	for _, seg := range segments {
		if seg == "" {
			continue
		}
		if current != "" {
			current += "/"
		}
		current += seg

		file, ok, err := c.lookup(ctx, client, current, parent)
		if err != nil {
			return "", err
		}
		if !ok {
			created, err := c.createFolder(ctx, client, parent, seg)
			if err != nil {
				return "", err
			}
			file = created
		} else if file.MimeType != folderMime {
			return "", ErrCollision
		}
		parent = file.ID
		c.remember(current, file)
	}

	return parent, nil
}

// lookup searches Drive for an entry with the exact name under the parent.
func (c *gdriveConnector) lookup(ctx context.Context, client *http.Client, key, parentID string) (driveFile, bool, error) {
	if file, ok := c.cached(key); ok {
		return file, true, nil
	}

	q := driveNameQuery(baseName(key), parentID)
	endpoint := driveAPI + "/files?q=" + url.QueryEscape(q) + "&fields=nextPageToken,incompleteSearch,files(id,name,mimeType,size,modifiedTime)&pageSize=2"

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return driveFile{}, false, (err)
	}

	resp, err := client.Do(req)
	if err != nil {
		return driveFile{}, false, (err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		return driveFile{}, false, c.driveError(resp, "lookup")
	}

	var result struct {
		Files            []driveFile `json:"files"`
		Next             string      `json:"nextPageToken"`
		IncompleteSearch bool
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return driveFile{}, false, (err)
	}

	if result.IncompleteSearch || len(result.Files) > 1 || result.Next != "" {
		return driveFile{}, false, ErrAmbiguousPath
	}
	if len(result.Files) == 0 {
		return driveFile{}, false, nil
	}

	c.remember(key, result.Files[0])
	return result.Files[0], true, nil
}

func (c *gdriveConnector) createFolder(ctx context.Context, client *http.Client, parentID, name string) (driveFile, error) {
	meta, _ := json.Marshal(map[string]any{
		"name":     name,
		"parents":  []string{parentID},
		"mimeType": "application/vnd.google-apps.folder",
	})

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, driveAPI+"/files?fields=id,name,mimeType", bytes.NewReader(meta))
	if err != nil {
		return driveFile{}, (err)
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return driveFile{}, (err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		return driveFile{}, c.driveError(resp, "create folder")
	}

	var file driveFile
	if err := json.NewDecoder(resp.Body).Decode(&file); err != nil {
		return driveFile{}, (err)
	}

	return file, nil
}

func (c *gdriveConnector) GetObject(ctx context.Context, key string) (io.ReadCloser, Object, error) {
	client, err := c.client(ctx)
	if err != nil {
		return nil, Object{}, err
	}

	file, ok, err := c.resolve(ctx, client, key)
	if err != nil {
		return nil, Object{}, err
	}
	if !ok {
		return nil, Object{}, errNotFound(key)
	}

	body, obj, err := c.download(ctx, client, key, file, "?alt=media")
	obj.ContentType = file.MimeType
	return body, obj, err
}

func (c *gdriveConnector) download(ctx context.Context, client *http.Client, key string, file driveFile, suffix string) (io.ReadCloser, Object, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, driveAPI+"/files/"+url.PathEscape(file.ID)+suffix, nil)
	if err != nil {
		return nil, Object{}, (err)
	}

	resp, err := client.Do(req)
	if err != nil {
		return nil, Object{}, (err)
	}

	if resp.StatusCode >= 300 {
		defer resp.Body.Close()
		return nil, Object{}, c.driveError(resp, "download")
	}

	if file.Size >= 0 && resp.ContentLength > 0 { // the cached size can be old
		file.Size = resp.ContentLength
	}
	return resp.Body, Object{ID: file.ID, Key: key, Size: file.Size, ETag: file.ID, LastModified: file.ModTime}, nil
}

func (c *gdriveConnector) StatObject(ctx context.Context, key string) (Object, error) {
	client, err := c.client(ctx)
	if err != nil {
		return Object{}, err
	}

	file, ok, err := c.resolve(ctx, client, key)
	if err != nil {
		return Object{}, err
	}
	if !ok {
		return Object{}, errNotFound(key)
	}

	return Object{ID: file.ID, Key: key, Size: file.Size, ETag: file.ID, ContentType: file.MimeType, LastModified: file.ModTime}, nil
}

func (c *gdriveConnector) DeleteObject(ctx context.Context, key string) error {
	client, err := c.client(ctx)
	if err != nil {
		return err
	}

	file, ok, err := c.resolve(ctx, client, key)
	if err != nil {
		return err
	}
	if !ok {
		return errNotFound(key)
	}
	if file.MimeType == folderMime {
		if err = c.refuseBlobFolder(ctx, client, file.ID); err != nil {
			return err
		}
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, driveAPI+"/files/"+file.ID, nil)
	if err != nil {
		return (err)
	}

	resp, err := client.Do(req)
	if err != nil {
		return (err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		return c.driveError(resp, "delete")
	}

	c.forget(key)
	return nil
}

// ListObjects lists files directly under the key prefix using Drive's parent
// query. With "/" as delimiter, immediate subfolders are common prefixes.
// Keep the original flat listing for callers without a delimiter.
func (c *gdriveConnector) ListObjects(ctx context.Context, prefix, delimiter, continuationToken string, maxKeys int) (ListPage, error) {
	client, err := c.client(ctx)
	if err != nil {
		return ListPage{}, err
	}

	folderID := c.rootFolder
	if prefix != "" {
		file, ok, err := c.resolve(ctx, client, strings.TrimSuffix(prefix, "/"))
		if err != nil {
			return ListPage{}, err
		}
		if ok {
			folderID = file.ID
		} else {
			return ListPage{}, nil
		}
	}

	q := fmt.Sprintf("%s in parents and trashed = false", driveQuote(folderID))
	if maxKeys <= 0 {
		maxKeys = 1000
	}
	endpoint := fmt.Sprintf("%s/files?q=%s&fields=nextPageToken,files(id,name,mimeType,size,modifiedTime,starred,shortcutDetails(targetId,targetMimeType))&pageSize=%d", driveAPI, url.QueryEscape(q), maxKeys)
	if continuationToken != "" {
		endpoint += "&pageToken=" + url.QueryEscape(continuationToken)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return ListPage{}, (err)
	}

	resp, err := client.Do(req)
	if err != nil {
		return ListPage{}, (err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		return ListPage{}, c.driveError(resp, "list")
	}

	var result struct {
		NextPageToken string      `json:"nextPageToken"`
		Files         []driveFile `json:"files"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return ListPage{}, (err)
	}

	page := ListPage{IsTruncated: result.NextPageToken != "", NextContinuationToken: result.NextPageToken}
	// Never cache listed names. Siblings can share a name and a literal slash is not a path.
	for _, f := range result.Files {
		key := f.Name
		if prefix != "" && !strings.HasSuffix(prefix, "/") {
			key = prefix + "/" + f.Name
		} else if prefix != "" {
			key = prefix + f.Name
		}

		if delimiter == "/" && f.MimeType == "application/vnd.google-apps.folder" {
			page.FolderObjects = append(page.FolderObjects, Object{Starred: f.Starred, ID: f.ID, Key: key, LastModified: f.ModTime})
			page.CommonPrefixes = append(page.CommonPrefixes, key+"/")
			continue
		}
		page.Objects = append(page.Objects, Object{ShortcutMime: f.ShortcutDetails.TargetMimeType, ShortcutTarget: f.ShortcutDetails.TargetID, Starred: f.Starred, ID: f.ID, Key: key, Size: f.Size, ETag: f.ID, ContentType: f.MimeType, LastModified: f.ModTime})
	}

	return page, nil
}

// CheckGoogleFolder checks every existing ancestor without trusting cached names.
// A manually typed prefix may include directories yet to be created.
func CheckGoogleFolder(ctx context.Context, conn Connector, prefix string) error {
	c, ok := conn.(*gdriveConnector)
	if !ok {
		return ErrNotSupported
	}
	fresh := &gdriveConnector{rootFolder: c.rootFolder, tokenSrc: c.tokenSrc, paths: map[string]driveFile{}}
	client, err := fresh.client(ctx)
	if err != nil {
		return err
	}
	parent := fresh.rootFolder
	key := ""
	for part := range strings.SplitSeq(prefix, "/") {
		key += part
		f, found, err := fresh.lookup(ctx, client, key, parent)
		if err != nil {
			return err
		}
		if !found {
			break
		}
		if f.MimeType != folderMime {
			return ErrCollision
		}
		parent = f.ID
		key += "/"
	}
	// A previous mapping may still cache the old folder and its descendants.
	c.mu.Lock()
	c.paths = fresh.paths
	c.mu.Unlock()
	return nil
}

// --- path helpers and the path → file cache ---

func (c *gdriveConnector) expirePaths() {
	c.mu.Lock()
	defer c.mu.Unlock()
	expire(c.paths, &c.pathsAt)
}

func (c *gdriveConnector) cached(key string) (driveFile, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	file, ok := c.paths[key]
	return file, ok
}

func (c *gdriveConnector) remember(key string, file driveFile) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.paths[key] = file
}

func (c *gdriveConnector) forget(key string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	delete(c.paths, key)
}

func baseName(key string) string {
	if i := strings.LastIndex(key, "/"); i >= 0 {
		return key[i+1:]
	}
	return key
}

func pathDir(key string) string {
	if i := strings.LastIndex(key, "/"); i >= 0 {
		return key[:i]
	}
	return ""
}

func newUploadID() (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", (err)
	}
	return fmt.Sprintf("%x", b), nil
}
