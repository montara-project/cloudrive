package connectors

import (
	"cmp"
	"context"
	"crypto/md5"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"
)

// gatewayTree gives an account without an S3 API what S3 clients rely on.
// See docs/s3-gateway.md.
type gatewayTree struct {
	Connector
	reg     *Registry
	account string
}

// Gateway opens an account for S3 clients.
func (r *Registry) Gateway(ctx context.Context, a AccountInput, protocol, slug string) (Connector, error) {
	conn, err := r.For(ctx, a, protocol, slug)
	if err != nil {
		return nil, err
	}
	if _, ok := conn.(*s3Connector); !ok {
		conn = gatewayTree{conn, r, a.ID.String()}
	}
	return WithoutVirtualBlobs(conn), nil
}

// tagged gives an object an ETag that changes with its content.
// See "ETags" in docs/s3-gateway.md.
func tagged(o Object) Object {
	id := cmp.Or(o.ID, o.ETag)
	o.ETag = fmt.Sprintf("%x-1", md5.Sum(fmt.Appendf(nil, "%s|%d|%d", id, o.Size, o.LastModified.UnixNano())))
	return o
}

// googleOnly is true for folders, documents and shortcuts of Google Drive.
func googleOnly(contentType string) bool {
	return strings.HasPrefix(contentType, "application/vnd.google-apps.")
}

// pathTTL limits how long changes made outside Cloudrive stay unseen.
const pathTTL = time.Minute

func expire[V any](paths map[string]V, since *time.Time) {
	if time.Since(*since) > pathTTL {
		clear(paths)
		*since = time.Now()
	}
}

func (t gatewayTree) expirePaths() {
	if c, ok := t.Connector.(interface{ expirePaths() }); ok {
		c.expirePaths()
	}
}

// exactReader fails when a body is shorter or longer than declared, so that a
// broken upload never replaces a file.
type exactReader struct {
	r    io.Reader
	left int64
}

func (e *exactReader) Read(p []byte) (int, error) {
	if e.left == 0 {
		var extra [1]byte
		n, err := io.ReadFull(e.r, extra[:])
		if n > 0 {
			return 0, io.ErrUnexpectedEOF
		}
		return 0, err
	}
	if int64(len(p)) > e.left {
		p = p[:e.left]
	}
	n, err := e.r.Read(p)
	e.left -= int64(n)
	if err == io.EOF {
		err = nil
		if e.left > 0 {
			err = io.ErrUnexpectedEOF
		}
	}
	return n, err
}

func (t gatewayTree) PutObject(ctx context.Context, key string, r io.Reader, size int64, contentType string) (Object, error) {
	if !treeName(key) || size < 0 {
		return Object{}, ErrInvalidPath
	}
	t.expirePaths()
	obj, err := t.Connector.PutObject(ctx, key, &exactReader{r, size}, size, contentType)
	if err != nil {
		return Object{}, err
	}
	return tagged(obj), nil
}

func (t gatewayTree) StatObject(ctx context.Context, key string) (Object, error) {
	if !treeName(key) {
		return Object{}, errNotFound(key)
	}
	t.expirePaths()
	obj, err := t.Connector.StatObject(ctx, key)
	if err != nil {
		return Object{}, err
	}
	if googleOnly(obj.ContentType) {
		return Object{}, errNotFound(key)
	}
	return tagged(obj), nil
}

func (t gatewayTree) GetObject(ctx context.Context, key string) (io.ReadCloser, Object, error) {
	if !treeName(key) {
		return nil, Object{}, errNotFound(key)
	}
	if _, ok := t.Connector.(*gdriveConnector); ok { // folders and documents, from the path cache
		if _, err := t.StatObject(ctx, key); err != nil {
			return nil, Object{}, err
		}
	}
	body, obj, err := t.Connector.GetObject(ctx, key)
	return body, tagged(obj), err
}

// GetObjectRange keeps the account's own range support.
func (t gatewayTree) GetObjectRange(ctx context.Context, key string, start, end, size int64) (io.ReadCloser, Object, error) {
	body, obj, err := ReadRange(ctx, t.Connector, key, start, end, size)
	return body, tagged(obj), err
}

func (t gatewayTree) DeleteObject(ctx context.Context, key string) error {
	if !treeName(strings.TrimSuffix(key, "/")) {
		return errNotFound(key)
	}
	t.expirePaths()
	if c, ok := t.Connector.(*gdriveConnector); ok {
		if err := c.recheck(ctx, key); err != nil {
			return err
		}
	}
	return t.Connector.DeleteObject(ctx, key)
}

// DeleteFile deletes an object but never a folder with its contents.
func (g blobGuard) DeleteFile(ctx context.Context, key string) error {
	if err := refuseBlob(key); err != nil {
		return err
	}
	if t, ok := g.Connector.(gatewayTree); ok {
		if _, err := t.StatObject(ctx, key); err != nil {
			return err
		}
	}
	return g.Connector.DeleteObject(ctx, key)
}

// FolderType marks the empty "name/" object that S3 clients use for a folder.
const FolderType = "application/x-directory"

// MakeFolder creates one empty folder.
func (g blobGuard) MakeFolder(ctx context.Context, key string) error {
	if err := refuseBlob(key); err != nil {
		return err
	}
	t, ok := g.Connector.(gatewayTree)
	if !ok {
		_, err := g.Connector.PutObject(ctx, key+"/", strings.NewReader(""), 0, FolderType)
		return err
	}
	if !treeName(key) {
		return ErrInvalidPath
	}
	editor, ok := t.Connector.(DriveEditor)
	if !ok {
		return ErrNotSupported
	}
	t.expirePaths()
	_, _, err := editor.Drive(ctx, DriveOperation{Action: "folder", Key: key})
	return err
}

type treeUpload struct {
	Account string  `json:"account"`
	Key     string  `json:"key"`
	Mime    string  `json:"mime"`
	Object  *Object `json:"object,omitempty"` // set once completed
}

func (t gatewayTree) parts() PartStore {
	return NewPartStore(t.reg.StagingDir, "cloudrive-gateway-multipart")
}

func (t gatewayTree) upload(key, uploadID string) (dir string, m treeUpload, err error) {
	if dir, err = t.parts().Load(uploadID, &m); err == nil && (m.Account != t.account || m.Key != key) {
		err = ErrNoSuchUpload
	}
	return dir, m, err
}

func (t gatewayTree) CreateMultipartUpload(_ context.Context, key, contentType string) (MultipartInfo, error) {
	if !treeName(key) {
		return MultipartInfo{}, ErrInvalidPath
	}
	id, err := t.parts().Create(treeUpload{Account: t.account, Key: key, Mime: cmp.Or(contentType, "application/octet-stream")})
	return MultipartInfo{UploadID: id}, err
}

func (t gatewayTree) UploadPart(_ context.Context, key, uploadID string, partNumber int, r io.Reader, size int64) (string, error) {
	dir, m, err := t.upload(key, uploadID)
	if err != nil {
		return "", err
	}
	if m.Object != nil {
		return "", ErrNoSuchUpload
	}
	return SavePart(dir, partNumber, r, size)
}

// CompleteMultipartUpload can outlast the client's patience. A repeated call
// waits for the running one and gets the same answer.
func (t gatewayTree) CompleteMultipartUpload(ctx context.Context, key, uploadID string, parts []CompletedPart) (Object, error) {
	obj, err, _ := t.reg.completing.Do(t.account+"/"+uploadID, func() (any, error) {
		dir, m, err := t.upload(key, uploadID)
		if err != nil {
			return Object{}, err
		}
		if m.Object != nil { // the first answer was lost
			return *m.Object, nil
		}
		body, err := OpenParts(dir, parts)
		if err != nil {
			return Object{}, err
		}
		defer body.Close()
		obj, err := t.PutObject(ctx, key, body, body.Size, m.Mime)
		if errors.Is(err, ErrMissing) { // would read as "no such upload"
			err = ErrPoolUnavailable
		}
		if err != nil {
			return Object{}, err
		}
		m.Object = &obj
		t.parts().Finish(dir, m)
		return obj, nil
	})
	return obj.(Object), err
}

func (t gatewayTree) AbortMultipartUpload(_ context.Context, key, uploadID string) error {
	dir, _, err := t.upload(key, uploadID)
	if err != nil {
		return err
	}
	return t.parts().Remove(dir)
}
