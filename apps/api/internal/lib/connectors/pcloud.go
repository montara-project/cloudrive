package connectors

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

type pcloudConnector struct {
	loginState
	host, root, email, password string
	client                      *http.Client
	login, edit                 sync.Mutex
	auth                        string
}

func newPCloudConnector(account AccountInput, creds Credentials) (*pcloudConnector, error) {
	var settings struct {
		Root string `json:"root_prefix"`
	}
	if len(account.Settings) > 0 && json.Unmarshal(account.Settings, &settings) != nil || settings.Root != "" && !pcPath(settings.Root) {
		return nil, ErrInvalidPath
	}
	c := &pcloudConnector{
		host: creds.string("host"), root: settings.Root,
		auth: creds.string("auth"), email: strings.TrimSpace(creds.string("email")), password: creds.string("password"),
		client: &http.Client{
			Timeout:       5 * time.Minute,
			Transport:     pcTransportWithTimeout(),
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
	}
	if c.host == "" {
		c.host = "eapi.pcloud.com"
	}
	if c.host != "api.pcloud.com" && c.host != "eapi.pcloud.com" {
		return nil, errPCRegion
	}
	if c.auth == "" && (c.email == "" || c.password == "") {
		return nil, ErrDenied
	}
	if c.auth != "" {
		c.password = ""
	}
	return c, nil
}

func pcPath(key string) bool {
	if !utf8.ValidString(key) || strings.Contains(key, "\\") || strings.IndexFunc(key, unicode.IsControl) >= 0 {
		return false
	}
	for _, s := range strings.Split(key, "/") {
		if strings.TrimSpace(s) == "" || s == "." || s == ".." {
			return false
		}
	}
	return true
}

type pcResponse struct {
	Error    string
	Location struct {
		ID            int
		API, Hostname string
	}
	LocationID       int
	Hostname         string
	Result           *int
	Auth             string
	Metadata         json.RawMessage
	Hosts            []string
	Path             string
	UsedQuota, Quota *int64
}

var ErrPCQuota = errors.New("pCloud quota exceeded")
var errPCResponse = errors.New("invalid pCloud response")

// Keep passwords and auth tokens out of URLs. Never forward provider error text
// or transport errors containing signed URLs to the gateway.
func (c *pcloudConnector) post(ctx context.Context, method, phase, contentType string, body io.Reader, length int64) (pcResponse, error) {
	var out pcResponse
	req, err := http.NewRequestWithContext(ctx, "POST", "https://"+c.host+"/"+method, body)
	if err != nil {
		return out, errPCResponse
	}
	req.Header.Set("Content-Type", contentType)
	req.ContentLength = length
	resp, err := c.client.Do(req)
	if err != nil {
		return out, errors.New("pCloud request failed")
	}
	defer resp.Body.Close()
	if resp.ContentLength > pcMaxResponse {
		return out, ErrNotSupported
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, pcMaxResponse+1))
	if len(data) > pcMaxResponse {
		return out, ErrNotSupported
	}
	if err == nil {
		err = json.Unmarshal(data, &out)
	}
	if err == nil && out.Result != nil && *out.Result != 0 {
		return out, c.failure(method, phase, out)
	}
	if resp.StatusCode == 401 || resp.StatusCode == 403 {
		return out, ErrDenied
	}
	if err != nil || resp.StatusCode != 200 || out.Result == nil {
		return out, errPCResponse
	}
	return out, nil
}

func (c *pcloudConnector) form(ctx context.Context, method string, v url.Values) (pcResponse, error) {
	v.Set("timeformat", "timestamp")
	data := v.Encode()
	phase := "operation"
	if method == "userinfo" {
		if v.Has("getauth") {
			phase = "password_login"
		} else if v.Has("getquota") {
			phase = "token_quota"
		}
	}
	return c.post(ctx, method, phase, "application/x-www-form-urlencoded", strings.NewReader(data), int64(len(data)))
}

func (c *pcloudConnector) token(ctx context.Context) (string, error) {
	c.login.Lock()
	defer c.login.Unlock()
	if c.blocked() {
		return "", errPCBackoff
	}
	if c.auth == "" {
		// pCloud uses userinfo with getauth for password login.
		out, err := c.form(ctx, "userinfo", url.Values{"username": {c.email}, "password": {c.password}, "getauth": {"1"}})
		if err != nil || out.Auth == "" {
			if ctx.Err() != nil {
				return "", ctx.Err()
			}
			c.failed()
			if err != nil {
				return "", err
			}
			return "", ErrDenied
		}
		c.until.Store(0)
		c.auth = out.Auth
	}
	return c.auth, nil
}

func (c *pcloudConnector) call(ctx context.Context, method string, v url.Values) (pcResponse, error) {
	token, err := c.token(ctx)
	if err != nil {
		return pcResponse{}, err
	}
	v.Set("auth", token)
	out, err := c.form(ctx, method, v)
	c.rejected(token, out, err)
	return out, err
}
func (c *pcloudConnector) rejected(token string, out pcResponse, err error) {
	if errors.Is(err, ErrDenied) && (out.Result == nil || *out.Result != 2003) {
		c.login.Lock()
		if c.auth == token {
			c.failed()
			if c.password != "" {
				c.auth = ""
			}
		}
		c.login.Unlock()
	}
}

func (c *pcloudConnector) Quota(ctx context.Context) (used, total int64, err error) {
	out, err := c.call(ctx, "userinfo", url.Values{"getquota": {"1"}})
	if err != nil {
		return 0, 0, err
	}
	if out.UsedQuota == nil || out.Quota == nil {
		return 0, 0, errPCResponse
	}
	return *out.UsedQuota, *out.Quota, nil
}

type pcEntry struct {
	Name, ContentType                string
	FileID, FolderID, Size, Modified int64
	IsFolder                         bool
	Contents                         []pcEntry
}

func (e pcEntry) object(key string) Object {
	id := fmt.Sprintf("f%d", e.FileID)
	if e.IsFolder {
		id = fmt.Sprintf("d%d", e.FolderID)
	}
	return Object{ID: id, Key: key, Size: e.Size, ContentType: e.ContentType, LastModified: time.Unix(e.Modified, 0)}
}

func (e pcEntry) valid() bool {
	return pcPath(e.Name) && !strings.Contains(e.Name, "/") && ((e.IsFolder && e.FolderID > 0) || (!e.IsFolder && e.FileID > 0 && e.Size >= 0))
}

func (c *pcloudConnector) children(ctx context.Context, parent int64, recursive bool) ([]pcEntry, error) {
	params := url.Values{"folderid": {fmt.Sprint(parent)}}
	if recursive {
		params.Set("recursive", "1")
	}
	out, err := c.call(ctx, "listfolder", params)
	if err != nil {
		return nil, err
	}
	var folder pcEntry
	if json.Unmarshal(out.Metadata, &folder) != nil || folder.FolderID != parent || folder.Contents == nil {
		return nil, errPCResponse
	}
	return folder.Contents, nil
}

func (c *pcloudConnector) lookup(ctx context.Context, parent int64, name string) (pcEntry, error) {
	children, err := c.children(ctx, parent, false)
	// A missing parent must never be treated as a free destination name.
	if errors.Is(err, ErrMissing) {
		return pcEntry{}, fmt.Errorf("pCloud parent: %w", err)
	}
	if err != nil {
		return pcEntry{}, err
	}
	var found pcEntry
	for _, e := range children {
		if !strings.EqualFold(e.Name, name) {
			continue
		}
		if !e.valid() {
			return pcEntry{}, errPCResponse
		}
		if found.Name != "" || e.Name != name {
			return pcEntry{}, ErrCollision
		}
		found = e
	}
	if found.Name == "" {
		return found, ErrMissing
	}
	return found, nil
}

func (c *pcloudConnector) folder(ctx context.Context, key string) (int64, error) {
	var id int64
	for _, dir := range []string{c.root, key} {
		if dir == "" {
			continue
		}
		if !pcPath(dir) {
			return 0, ErrInvalidPath
		}
		for _, part := range strings.Split(dir, "/") {
			e, err := c.lookup(ctx, id, part)
			if err != nil {
				return 0, err
			}
			if !e.IsFolder {
				return 0, ErrMissing
			}
			id = e.FolderID
		}
	}
	return id, nil
}

func (c *pcloudConnector) StatObject(ctx context.Context, key string) (Object, error) {
	if !pcPath(key) {
		return Object{}, ErrInvalidPath
	}
	parent, err := c.folder(ctx, pathDir(key))
	if err != nil {
		return Object{}, err
	}
	e, err := c.lookup(ctx, parent, baseName(key))
	if err != nil {
		return Object{}, err
	}
	if e.IsFolder {
		return Object{}, ErrMissing
	}
	return e.object(key), nil
}

// listfolder has no cursor. Sort by relative key and resume after the last
// emitted key, including folder prefixes in the same page budget as files.
func (c *pcloudConnector) ListObjects(ctx context.Context, prefix, delimiter, token string, limit int) (ListPage, error) {
	var page ListPage
	if delimiter != "" && delimiter != "/" {
		return page, ErrNotSupported
	}
	if prefix != "" && !pcPath(strings.TrimSuffix(prefix, "/")) {
		return page, ErrInvalidPath
	}
	dir := pathDir(prefix)
	id, err := c.folder(ctx, dir)
	if err != nil {
		return page, err
	}
	children, err := c.children(ctx, id, delimiter == "")
	if err != nil {
		return page, err
	}
	var items []Object
	var collect func(string, []pcEntry) error
	collect = func(base string, entries []pcEntry) error {
		for _, e := range entries {
			if !e.valid() {
				continue
			}
			key := base + e.Name
			if e.IsFolder {
				key += "/"
				if delimiter == "" {
					if err := collect(key, e.Contents); err != nil {
						return err
					}
					continue
				}
			}
			if strings.HasPrefix(key, prefix) && key > token {
				items = append(items, e.object(key))
			}
		}
		return nil
	}
	if dir != "" {
		dir += "/"
	}
	if err := collect(dir, children); err != nil {
		return page, err
	}
	sort.Slice(items, func(i, j int) bool { return items[i].Key < items[j].Key })
	if limit <= 0 {
		limit = 1000
	}
	if len(items) > limit {
		items = items[:limit]
		page.IsTruncated = true
		page.NextContinuationToken = items[limit-1].Key
	}
	for _, item := range items {
		if strings.HasSuffix(item.Key, "/") {
			page.CommonPrefixes = append(page.CommonPrefixes, item.Key)
			page.FolderObjects = append(page.FolderObjects, item)
		} else {
			page.Objects = append(page.Objects, item)
		}
	}
	return page, nil
}
