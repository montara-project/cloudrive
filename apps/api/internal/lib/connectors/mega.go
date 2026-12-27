package connectors

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"math"
	"net/http"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode"
	"unicode/utf8"

	mega "github.com/t3rm1n4l/go-mega"
)

// Registry owns one connector per account. Serialize login, name checks and
// mutations. Download streams retain their own SDK download after setup.
type megaConnector struct {
	loginState
	closed  *atomic.Bool
	mu      sync.Mutex
	root    string
	login   func(*atomic.Bool) (*mega.Mega, error)
	retired *atomic.Bool
	client  *mega.Mega
}

// go-mega starts a dedicated, endless pollEvents goroutine after login.
// Returning an HTTP error makes it retry forever. Retire only that goroutine
// at its next /sc poll when the session expires or Registry rotates credentials.
// Never interrupt a foreground API call or a transfer in progress.
type megaTransport struct {
	current func() bool
	retired *atomic.Bool
}

func (tr megaTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.Scheme != "https" {
		return nil, ErrDenied
	}
	poll := r.Method == http.MethodPost && r.Body == nil && r.URL.Scheme+"://"+r.URL.Host+r.URL.Path == mega.API_URL+"/sc" && r.URL.Query().Has("sn")
	if poll && (tr.retired.Load() || tr.current != nil && !tr.current()) {
		runtime.Goexit()
	}
	resp, err := http.DefaultTransport.RoundTrip(r)
	// The SDK can return nil error on non-200 API responses after retries.
	// 402 carries MEGA's challenge which the SDK handles itself.
	if err == nil && r.URL.Path == "/cs" && resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusPaymentRequired {
		resp.Body.Close()
		return nil, errors.New("MEGA API unavailable")
	}
	return resp, err
}

func newMegaConnector(a AccountInput, creds Credentials, current func() bool) (*megaConnector, error) {
	email, password := strings.TrimSpace(creds.string("email")), creds.string("password")
	if email == "" || password == "" {
		return nil, errors.New("MEGA requires email and password")
	}
	var settings struct {
		Root string `json:"root_prefix"`
	}
	if len(a.Settings) > 0 && json.Unmarshal(a.Settings, &settings) != nil {
		return nil, ErrInvalidPath
	}
	if settings.Root != "" && !megaPath(settings.Root) {
		return nil, ErrInvalidPath
	}
	return &megaConnector{root: settings.Root, login: func(retired *atomic.Bool) (*mega.Mega, error) {
		m := mega.New().SetLogger(nil).SetDebugger(nil)
		m.SetAPIUrl(mega.API_URL)
		m.SetHTTPS(true)
		m.SetRetries(0)
		m.SetClient(&http.Client{Timeout: 45 * time.Second, Transport: megaTransport{current, retired}})
		if err := m.Login(email, password); err != nil {
			return nil, ErrDenied
		}
		m.SetRetries(2)
		return m, nil
	}}, nil
}

func (c *megaConnector) session(ctx context.Context) (*mega.Mega, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if c.blocked() {
		return nil, ErrDenied
	}
	if c.client == nil {
		c.retired = new(atomic.Bool)
		m, err := c.login(c.retired)
		if err != nil {
			c.failed()
			return nil, err
		}
		c.until.Store(0)
		c.client = m
	}
	return c.client, ctx.Err()
}

// Never propagate upstream errors containing session URLs or node keys.
func (c *megaConnector) safe(err error) error {
	switch err {
	case nil, ErrMissing, ErrCollision, errUploadName, ErrInvalidPath, ErrNotSupported, ErrDenied, context.Canceled, context.DeadlineExceeded:
		return err
	case mega.ESID:
		c.retired.Store(true)
		c.client = nil
		return ErrDenied
	case mega.EACCESS:
		return ErrDenied
	case mega.ENOENT:
		return ErrMissing
	default:
		return errors.New("MEGA operation failed")
	}
}

func megaPath(key string) bool {
	if !utf8.ValidString(key) || strings.Contains(key, "\\") || strings.IndexFunc(key, unicode.IsControl) >= 0 {
		return false
	}
	for name := range strings.SplitSeq(key, "/") {
		if name == "." || name == ".." || strings.TrimSpace(name) == "" {
			return false
		}
	}
	return true
}

// MEGA allows duplicate names. Never select an arbitrary sibling, even
// when a caller supplies an ID. Resolve only from the current account root.
func megaChild(m *mega.Mega, parent *mega.Node, name string) (*mega.Node, error) {
	children, err := m.FS.GetChildren(parent)
	if err != nil {
		return nil, err
	}
	var match *mega.Node
	for _, n := range children {
		if n.GetName() == name {
			if match != nil {
				return nil, ErrCollision
			}
			match = n
		}
	}
	return match, nil
}

func (c *megaConnector) folder(m *mega.Mega, key string) (*mega.Node, error) {
	n := m.FS.GetRoot()
	if n == nil {
		return nil, ErrMissing
	}
	for _, dir := range []string{c.root, key} {
		if dir == "" {
			continue
		}
		if !megaPath(dir) {
			return nil, ErrInvalidPath
		}
		for part := range strings.SplitSeq(dir, "/") {
			next, err := megaChild(m, n, part)
			if err != nil {
				return nil, err
			}
			if next == nil || next.GetType() != mega.FOLDER {
				return nil, ErrMissing
			}
			n = next
		}
	}
	return n, nil
}

func megaObject(n *mega.Node, key string) Object {
	return Object{ID: n.GetHash(), ETag: n.GetHash(), Key: key, Size: n.GetSize(), ContentType: contentTypeFor(key), LastModified: n.GetTimeStamp()}
}

func (*megaConnector) SupportsDownloadRange() bool { return true }

func (c *megaConnector) Drive(ctx context.Context, op DriveOperation) (io.ReadCloser, Object, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	body, obj, err := c.drive(ctx, op)
	return body, obj, c.safe(err)
}

func (c *megaConnector) drive(ctx context.Context, op DriveOperation) (io.ReadCloser, Object, error) {
	if !megaPath(op.Key) {
		return nil, Object{}, ErrInvalidPath
	}
	if op.Thumbnail || op.Action == "upload" && (op.Size < 0 || op.Size > 64<<20 || op.Body == nil) {
		return nil, Object{}, ErrNotSupported
	}
	m, err := c.session(ctx)
	if err != nil {
		return nil, Object{}, err
	}
	parent, err := c.folder(m, pathDir(op.Key))
	if err != nil {
		return nil, Object{}, err
	}
	name := baseName(op.Key)
	n, err := megaChild(m, parent, name)
	if op.Action == "upload" && (n != nil || err == ErrCollision) {
		return nil, Object{}, errUploadName
	}
	if err != nil {
		return nil, Object{}, err
	}
	if op.Action == "upload" || op.Action == "folder" {
		if n != nil {
			return nil, Object{}, ErrCollision
		}
		if op.Action == "folder" {
			n, err = m.CreateDir(name, parent)
		} else {
			n, err = megaUpload(ctx, m, parent, name, op)
		}
		if err != nil {
			return nil, Object{}, err
		}
		if n == nil {
			return nil, Object{}, ErrMissing
		}
		return nil, megaObject(n, op.Key), nil
	}
	if n == nil || op.ID != "" && op.ID != n.GetHash() {
		return nil, Object{}, ErrMissing
	}
	switch op.Action {
	case "stat", "download":
		if n.GetType() != mega.FILE {
			return nil, Object{}, ErrNotSupported
		}
		obj := megaObject(n, op.Key)
		if op.Action == "stat" {
			return nil, obj, nil
		}
		r, err := megaDownload(ctx, m, n, obj.Size, op.Range)
		return r, obj, err
	case "trashFile":
		if n.GetType() != mega.FILE {
			return nil, Object{}, ErrNotSupported
		}
		fallthrough
	case "trash":
		return nil, Object{}, m.Delete(n, false)
	case "rename", "move":
		if op.Action == "rename" {
			name = op.Destination
			if !megaPath(name) || strings.Contains(name, "/") {
				return nil, Object{}, ErrInvalidPath
			}
		} else {
			if op.Destination == op.Key || strings.HasPrefix(op.Destination, op.Key+"/") {
				return nil, Object{}, ErrInvalidPath
			}
			parent, err = c.folder(m, op.Destination)
			if err != nil {
				return nil, Object{}, err
			}
		}
		other, err := megaChild(m, parent, name)
		if err != nil {
			return nil, Object{}, err
		}
		if other != nil {
			return nil, Object{}, ErrCollision
		}
		if op.Action == "rename" {
			err = m.Rename(n, name)
		} else {
			err = m.Move(n, parent)
		}
		return nil, Object{}, err
	default:
		return nil, Object{}, ErrNotSupported
	}
}

func megaUpload(ctx context.Context, m *mega.Mega, parent *mega.Node, name string, op DriveOperation) (*mega.Node, error) {
	up, err := m.NewUpload(parent, name, op.Size)
	if err != nil {
		return nil, err
	}
	for i := 0; i < up.Chunks(); i++ {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		_, size, err := up.ChunkLocation(i)
		if err != nil {
			return nil, err
		}
		chunk := make([]byte, size)
		if _, err = io.ReadFull(op.Body, chunk); err != nil {
			return nil, err
		}
		if err = up.UploadChunk(i, chunk); err != nil {
			return nil, err
		}
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	return up.Finish()
}

// Fetch only intersecting chunks. go-mega verifies the file MAC in Finish
// when it has all chunks. Verify before releasing the last bytes since
// preview clients may stop reading exactly at Content-Length.
func megaDownload(ctx context.Context, m *mega.Mega, n *mega.Node, size int64, value string) (io.ReadCloser, error) {
	start, end := int64(0), size-1
	if value != "" {
		var ok bool
		start, end, ok = MediaRange(value, size)
		if !ok {
			return nil, ErrNotSupported
		}
	}
	dl, err := m.NewDownload(n)
	if err != nil {
		return nil, err
	}
	r, w := io.Pipe()
	go func() {
		defer w.Close()
		for i := 0; i < dl.Chunks(); i++ {
			if ctx.Err() != nil {
				w.CloseWithError(ctx.Err())
				return
			}
			pos, count, err := dl.ChunkLocation(i)
			if err != nil {
				break
			}
			if pos+int64(count) <= start {
				continue
			}
			chunk, err := dl.DownloadChunk(i)
			if err != nil || len(chunk) != count {
				break
			}
			last := pos+int64(count) > end
			if last && dl.Finish() != nil {
				break
			}
			if _, err = w.Write(chunk[max(0, start-pos):min(int64(count), end-pos+1)]); err != nil || last {
				return
			}
		}
		if size != 0 {
			w.CloseWithError(errors.New("MEGA download failed"))
		}
	}()
	return r, nil
}

func (c *megaConnector) Quota(ctx context.Context) (int64, int64, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	m, err := c.session(ctx)
	if err != nil {
		return 0, 0, c.safe(err)
	}
	q, err := m.GetQuota()
	if q.Cstrg > math.MaxInt64 || q.Mstrg > math.MaxInt64 {
		return 0, 0, errors.New("invalid MEGA quota")
	}
	return int64(q.Cstrg), int64(q.Mstrg), c.safe(err)
}

func (c *megaConnector) PutObject(ctx context.Context, key string, r io.Reader, size int64, contentType string) (Object, error) {
	_, obj, err := c.Drive(ctx, DriveOperation{Action: "upload", Key: key, Body: r, Size: size, ContentType: contentType})
	return obj, err
}

func (c *megaConnector) GetObject(ctx context.Context, key string) (io.ReadCloser, Object, error) {
	return c.Drive(ctx, DriveOperation{Action: "download", Key: key})
}

func (c *megaConnector) StatObject(ctx context.Context, key string) (Object, error) {
	_, obj, err := c.Drive(ctx, DriveOperation{Action: "stat", Key: key})
	return obj, err
}

func (c *megaConnector) DeleteObject(ctx context.Context, key string) error {
	_, _, err := c.Drive(ctx, DriveOperation{Action: "trashFile", Key: key})
	return err
}

func (*megaConnector) CreateMultipartUpload(context.Context, string, string) (MultipartInfo, error) {
	return MultipartInfo{}, ErrNotSupported
}

func (*megaConnector) UploadPart(context.Context, string, string, int, io.Reader, int64) (string, error) {
	return "", ErrNotSupported
}

func (*megaConnector) CompleteMultipartUpload(context.Context, string, string, []CompletedPart) (Object, error) {
	return Object{}, ErrNotSupported
}

func (*megaConnector) AbortMultipartUpload(context.Context, string, string) error {
	return ErrNotSupported
}
