package connectors

import (
	"context"
	"errors"
	"io"
	"io/fs"
	"os"
	"path"
	"strings"
	"sync"
	"unicode"

	"cloudrive/api/internal/config"

	"github.com/google/uuid"
)

type localConnector struct{ folder string }

const localTempPrefix = ".cloudrive-upload-"

func localPath(key string) bool {
	if !fs.ValidPath(key) || key == "." || strings.ContainsAny(key, "\\:") || strings.IndexFunc(key, unicode.IsControl) >= 0 {
		return false
	}
	for part := range strings.SplitSeq(key, "/") {
		if strings.TrimSpace(part) == "" || strings.HasPrefix(part, localTempPrefix) {
			return false
		}
	}
	return true
}

// Check every component with Lstat, including the parent of a new leaf.
// os.Root also confines the actual syscall if a symlink appears after a check.
func localInfo(root *os.Root, key string) (fs.FileInfo, error) {
	if !localPath(key) {
		return nil, ErrInvalidPath
	}
	var info fs.FileInfo
	var err error
	name := ""
	for part := range strings.SplitSeq(key, "/") {
		name = path.Join(name, part)
		info, err = root.Lstat(name)
		if err != nil {
			if errors.Is(err, fs.ErrNotExist) {
				return nil, ErrMissing
			}
			return nil, ErrDenied
		}
		if !info.IsDir() && !info.Mode().IsRegular() {
			return nil, ErrDenied
		}
		if name != key && !info.IsDir() {
			return nil, ErrMissing
		}
	}
	return info, nil
}

func (c *localConnector) open() (*os.Root, error) {
	dir := config.LocalStorageRoot()
	if dir == "" {
		return nil, ErrDenied
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, ErrDenied
	}
	defer root.Close()
	info, err := localInfo(root, c.folder)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() {
		return nil, ErrInvalidPath
	}
	account, err := root.OpenRoot(c.folder)
	if err != nil {
		return nil, ErrDenied
	}
	opened, err := account.Stat(".")
	if err != nil || !os.SameFile(info, opened) {
		account.Close()
		return nil, ErrDenied
	}
	return account, nil
}

func NewLocalConnector(creds Credentials) (Connector, error) {
	c := &localConnector{folder: creds.string("subfolder")}
	root, err := c.open()
	if err != nil {
		return nil, err
	}
	root.Close()
	return c, nil
}

func localObject(key string, info fs.FileInfo) Object {
	return Object{Key: key, Size: info.Size(), LastModified: info.ModTime(), ContentType: contentTypeFor(key), ETag: etagFor(info)}
}

func (c *localConnector) StatObject(ctx context.Context, key string) (Object, error) {
	root, err := c.open()
	if err != nil {
		return Object{}, err
	}
	defer root.Close()
	info, err := localInfo(root, key)
	if err != nil {
		return Object{}, err
	}
	if info.IsDir() {
		return Object{}, ErrMissing
	}
	return localObject(key, info), ctx.Err()
}

func (c *localConnector) GetObject(ctx context.Context, key string) (io.ReadCloser, Object, error) {
	return c.Drive(ctx, DriveOperation{Action: "download", Key: key})
}

func localDownload(root *os.Root, op DriveOperation, info fs.FileInfo) (io.ReadCloser, Object, error) {
	if info.IsDir() {
		return nil, Object{}, ErrMissing
	}
	f, err := root.Open(op.Key)
	if err != nil {
		return nil, Object{}, err
	}
	opened, err := f.Stat()
	if err != nil || !os.SameFile(info, opened) || !opened.Mode().IsRegular() {
		f.Close()
		return nil, Object{}, ErrDenied
	}
	obj := localObject(op.Key, opened)
	if op.Range == "" {
		return f, obj, nil
	}
	start, end, ok := MediaRange(op.Range, obj.Size)
	if !ok {
		f.Close()
		return nil, obj, ErrInvalidPath
	}
	return struct {
		io.Reader
		io.Closer
	}{io.NewSectionReader(f, start, end-start+1), f}, obj, nil
}

func (c *localConnector) DeleteObject(ctx context.Context, key string) error {
	_, _, err := c.Drive(ctx, DriveOperation{Action: "delete", Key: key})
	if errors.Is(err, ErrMissing) {
		return nil
	}
	return err
}

// Accounts can share a directory. Serialize collision checks with publication
// and other mutations across connectors, without holding a lock while streaming.
var localEdit sync.Mutex

func (c *localConnector) Drive(ctx context.Context, op DriveOperation) (io.ReadCloser, Object, error) {
	if err := ctx.Err(); err != nil {
		return nil, Object{}, err
	}
	if op.Action == "restore" {
		return nil, Object{}, ErrNotSupported
	}
	root, err := c.open()
	if err != nil {
		return nil, Object{}, err
	}
	defer root.Close()
	if op.Action == "upload" {
		obj, err := localUpload(ctx, root, op, op.Replace)
		return nil, obj, err
	}
	if op.Action != "download" {
		localEdit.Lock()
		defer localEdit.Unlock()
	}
	info, err := localInfo(root, op.Key)
	if op.Action == "folder" {
		if err == nil {
			return nil, Object{}, ErrCollision
		}
		if errors.Is(err, ErrMissing) {
			err = root.Mkdir(op.Key, 0750)
		}
		return nil, Object{}, err
	}
	if err != nil {
		return nil, Object{}, err
	}
	switch op.Action {
	case "download":
		return localDownload(root, op, info)
	case "delete":
		// Permanent deletion, limited to files and empty folders.
		return nil, Object{}, root.Remove(op.Key)
	case "rename", "move":
		dest := op.Destination
		if op.Action == "rename" {
			if !localPath(dest) || strings.Contains(dest, "/") {
				return nil, Object{}, ErrInvalidPath
			}
			dest = path.Join(path.Dir(op.Key), dest)
		} else {
			if dest != "" && !localPath(dest) {
				return nil, Object{}, ErrInvalidPath
			}
			dest = path.Join(dest, path.Base(op.Key))
		}
		if strings.HasPrefix(dest, op.Key+"/") {
			return nil, Object{}, ErrInvalidPath
		}
		if _, err = localInfo(root, dest); err == nil {
			return nil, Object{}, ErrCollision
		}
		if !errors.Is(err, ErrMissing) {
			return nil, Object{}, err
		}
		return nil, Object{}, root.Rename(op.Key, dest)
	default:
		return nil, Object{}, ErrNotSupported
	}
}

func (c *localConnector) PutObject(ctx context.Context, key string, r io.Reader, size int64, _ string) (Object, error) {
	root, err := c.open()
	if err != nil {
		return Object{}, err
	}
	defer root.Close()
	return localUpload(ctx, root, DriveOperation{Key: key, Body: r, Size: size}, true)
}

func localUpload(ctx context.Context, root *os.Root, op DriveOperation, replace bool) (Object, error) {
	if op.Size < 0 || op.Size > 64<<20 || op.Body == nil {
		return Object{}, ErrInvalidPath
	}
	info, err := localInfo(root, op.Key)
	original := info
	if op.Replace && err != nil {
		return Object{}, err
	}
	if err == nil && !replace && info.Mode().IsRegular() {
		return Object{}, ErrReplaceable
	}
	if err == nil && !replace {
		return Object{}, errUploadName
	}
	if err == nil && info.IsDir() {
		return Object{}, ErrCollision
	}
	if err != nil && !errors.Is(err, ErrMissing) {
		return Object{}, err
	}
	parent, err := root.OpenRoot(path.Dir(op.Key))
	if err != nil {
		return Object{}, ErrMissing
	}
	defer parent.Close()
	tmp := localTempPrefix + uuid.NewString()
	f, err := parent.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return Object{}, err
	}
	defer parent.Remove(tmp)
	n, writeErr := io.Copy(f, io.LimitReader(op.Body, op.Size+1))
	if err = errors.Join(writeErr, f.Close(), ctx.Err()); err != nil {
		return Object{}, err
	}
	if n != op.Size {
		return Object{}, io.ErrUnexpectedEOF
	}
	localEdit.Lock()
	defer localEdit.Unlock()
	// Recheck the entire destination after streaming. A concurrent move
	// must not silently publish a file under a different parent.
	if err := ctx.Err(); err != nil {
		return Object{}, err
	}
	if dir := path.Dir(op.Key); dir != "." {
		current, err := localInfo(root, dir)
		if err != nil {
			return Object{}, err
		}
		pinned, err := parent.Stat(".")
		if err != nil || !os.SameFile(current, pinned) {
			return Object{}, ErrCollision
		}
	}
	name := path.Base(op.Key)
	info, err = localInfo(parent, name)
	if op.Replace && (err != nil || !os.SameFile(original, info)) {
		return Object{}, ErrCollision
	}
	if err == nil && (!replace || info.IsDir()) {
		return Object{}, ErrCollision
	}
	if err != nil && !errors.Is(err, ErrMissing) {
		return Object{}, err
	}
	info, err = parent.Lstat(tmp)
	if err != nil || !info.Mode().IsRegular() {
		return Object{}, ErrDenied
	}
	if err = parent.Rename(tmp, name); err != nil {
		return Object{}, err
	}
	return localObject(op.Key, info), nil
}

func (c *localConnector) CreateMultipartUpload(context.Context, string, string) (MultipartInfo, error) {
	return MultipartInfo{}, ErrNotSupported
}
func (c *localConnector) UploadPart(context.Context, string, string, int, io.Reader, int64) (string, error) {
	return "", ErrNotSupported
}
func (c *localConnector) CompleteMultipartUpload(context.Context, string, string, []CompletedPart) (Object, error) {
	return Object{}, ErrNotSupported
}
func (c *localConnector) AbortMultipartUpload(context.Context, string, string) error {
	return ErrNotSupported
}
