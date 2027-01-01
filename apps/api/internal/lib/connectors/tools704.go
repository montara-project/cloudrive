package connectors

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
)

var (
	ErrToolsConsent = errors.New("Google authorization required")
	ErrToolsChanged = errors.New("version changed")
	ErrToolsPinned  = errors.New("revision pinned but not restored")
	ErrToolsLimit   = errors.New("file exceeds limit")
	toolID          = regexp.MustCompile("^[A-Za-z0-9_-]{1,256}$")
)

type Tools704Request struct {
	Parent     string
	Copy, Risk bool
	Authorize  func(context.Context) error `json:"-"`
	Progress   func(string, int64, int64)  `json:"-"`

	ID, Token, Format, Name, Text, Kind, After, Before, Owner, Starred string
	Revision, Head, Confirm                                            string
	Pin                                                                bool
	Trashed                                                            bool // only item and revisions may read a trashed file
}
type Tools704Provider interface {
	Tools704(context.Context, json.RawMessage, string, Tools704Request) (any, error)
}
type toolSession struct {
	ctx       context.Context
	client    *http.Client
	root      string
	folders   map[string]bool
	remaining int
	trashed   string // the one file that may be in Trash
}
type toolFile struct {
	CopyAllowed bool `json:"copyAllowed"`

	ID       string   `json:"id"`
	Name     string   `json:"name"`
	Mime     string   `json:"mimeType"`
	Head     string   `json:"headRevisionId,omitempty"`
	Modified string   `json:"modifiedTime"`
	Parents  []string `json:"parents,omitempty"`
	Trashed  *bool    `json:"trashed"`
	Caps     struct {
		Copy     bool `json:"canCopy"`
		Add      bool `json:"canAddChildren"`
		List     bool `json:"canListChildren"`
		Download bool `json:"canDownload"`
		Read     bool `json:"canReadRevisions"`
		Write    bool `json:"canModifyContent"`
	} `json:"capabilities"`
	etag string
}

func (c *gdriveConnector) Tools704(ctx context.Context, settings json.RawMessage, op string, q Tools704Request) (any, error) {
	root, err := googleRoot(settings)
	if err != nil || !toolID.MatchString(root) || len(q.Token) > 2048 {
		return nil, ErrInvalidPath
	}
	client, err := c.client(ctx)
	if err != nil {
		return nil, err
	}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	s := toolSession{ctx: ctx, client: client, folders: map[string]bool{}, remaining: 80}
	if op == "changes" {
		return c.toolsChanges(&s, root)
	}
	if op != "search" && (!toolID.MatchString(q.ID) || q.ID == "root") {
		return nil, ErrInvalidPath
	}
	base, err := s.get(root)
	if err != nil {
		return nil, err
	}
	if base.Mime != folderMime || !base.Caps.List {
		return nil, ErrDenied
	}
	s.root = base.ID
	if op == "search" {
		return s.search(q)
	}
	if q.Trashed && (op == "item" || op == "revisions") {
		s.trashed = q.ID
	}
	f, err := s.scoped(q.ID)
	if err != nil {
		return nil, err
	}
	switch op {
	case "item":
		if *f.Trashed { // a version can only be restored outside Trash
			f.Caps.Write = false
			return f, nil
		}
		if f.Caps.Copy && f.Caps.Read && f.Caps.Download && f.Head != "" {
			parent, e := s.get(f.Parents[0])
			f.CopyAllowed = e == nil && parent.Caps.Add && parent.Mime == folderMime
		}
		f.Caps.Write = f.Caps.Write && strongTag704(f.etag)
		return f, nil
	case "export":
		return s.export(f, q.Format)
	case "activity":
		return s.activity(f.ID, q.Token)
	case "revisions":
		return s.revisions(f, q.Token)
	case "restore":
		select {
		case restoreSlots704 <- struct{}{}:
			defer func() { <-restoreSlots704 }()
		default:
			return nil, ErrGoogleQuota
		}
		result, err := s.restore(f, q)
		if err == nil || errors.Is(err, ErrToolsPinned) {
			c.clear704()
		}
		return result, err
	}
	return nil, ErrNotSupported
}
func (c *gdriveConnector) clear704() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.paths = map[string]driveFile{}
}
func (s *toolSession) request(method, endpoint string, body []byte, mime, etag string, out any, limit int64) (string, error) {
	if s.remaining <= 0 {
		return "", ErrGoogleQuota
	}
	s.remaining--
	req, err := http.NewRequestWithContext(s.ctx, method, endpoint, bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	if mime != "" {
		req.Header.Set("Content-Type", mime)
	}
	if etag != "" {
		req.Header.Set("If-Match", etag)
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case 401:
		return "", ErrToolsConsent
	case 403:
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 8192))
		if bytes.Contains(b, []byte("ACCESS_TOKEN_SCOPE_INSUFFICIENT")) || bytes.Contains(b, []byte("insufficientPermissions")) {
			return "", ErrToolsConsent
		}
		if bytes.Contains(b, []byte("LimitExceeded")) || bytes.Contains(b, []byte("quotaExceeded")) {
			return "", ErrGoogleQuota
		}
		return "", ErrDenied
	case 404:
		return "", ErrMissing
	case 412:
		return "", ErrToolsChanged
	case 429:
		return "", ErrGoogleQuota
	case 400, 410:
		return "", ErrInvalidPath
	case 200:
	default:
		return "", errors.New("Google request failed")
	}
	b, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil {
		return "", err
	}
	if int64(len(b)) > limit {
		return "", ErrToolsLimit
	}
	if dst, ok := out.(*[]byte); ok {
		*dst = b
	} else if err = json.Unmarshal(b, out); err != nil {
		return "", err
	}
	return resp.Header.Get("ETag"), nil
}
func (s *toolSession) read(path string, values url.Values, out any) error {
	_, err := s.request("GET", driveAPI+path+"?"+values.Encode(), nil, "", "", out, 2<<20)
	return err
}

const toolFields = "id,name,mimeType,modifiedTime,headRevisionId,trashed,parents,capabilities(canCopy,canAddChildren,canListChildren,canDownload,canReadRevisions,canModifyContent)"

func (s *toolSession) get(id string) (f toolFile, err error) {
	if !toolID.MatchString(id) {
		return f, ErrDenied
	}
	f.etag, err = s.request("GET", driveAPI+"/files/"+id+"?fields="+toolFields, nil, "", "", &f, 1<<20)
	if err == nil && (!toolID.MatchString(f.ID) || (id != "root" && id != f.ID) || f.Trashed == nil || *f.Trashed && f.ID != s.trashed || f.Mime == "") {
		err = ErrMissing
	}
	return
}
func (s *toolSession) scoped(id string) (toolFile, error) {
	f, err := s.get(id)
	if err != nil {
		return f, err
	}
	return f, s.verify(f)
}
func (s *toolSession) verify(f toolFile) error {
	if !toolID.MatchString(f.ID) || f.ID == s.root || f.Trashed == nil || *f.Trashed && f.ID != s.trashed || f.Mime == "" {
		return ErrDenied
	}
	if err := refuseBlob(f.Name); err != nil {
		return err
	}
	seen := map[string]bool{}
	original := f.ID
	for len(f.Parents) == 1 && len(seen) <= 50 {
		parent := f.Parents[0]
		if parent == s.root || s.folders[parent] {
			for id := range seen {
				s.folders[id] = true
			}
			return nil
		}
		if parent == original || seen[parent] || parent == "root" {
			return ErrDenied
		}
		seen[parent] = true
		node, err := s.get(parent)
		if err != nil {
			return err
		}
		if node.Mime != folderMime || !node.Caps.List {
			return ErrDenied
		}
		f = node
	}
	return ErrDenied
}

const native704 = "application/vnd.google-apps."

var formats704 = map[string]map[string]string{
	"document":     {"docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"},
	"spreadsheet":  {"xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "csv": "text/csv"},
	"presentation": {"pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation"},
}

func (s *toolSession) export(f toolFile, format string) ([]byte, error) {
	kind, native := strings.CutPrefix(f.Mime, native704)
	mime := formats704[kind][format]
	if !native || mime == "" {
		return nil, ErrNotSupported
	}
	if !f.Caps.Download {
		return nil, ErrDenied
	}
	var data []byte
	_, err := s.request("GET", driveAPI+"/files/"+f.ID+"/export?mimeType="+url.QueryEscape(mime), nil, "", "", &data, 10<<20)
	return data, err
}
