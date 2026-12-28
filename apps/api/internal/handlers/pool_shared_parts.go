package handlers

import (
	"context"
	"crypto/md5"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

// Google cannot join parts, so they wait on the gateway's disk until Complete,
// as they do for a single Google account.
//
// shortcut: parts are lost with the disk, and replicas need a shared
// S3_STAGING_DIR. The client then gets NoSuchUpload and starts again.
const sharedPartsTTL = 7 * 24 * time.Hour

type sharedUpload struct {
	Pool   uuid.UUID          `json:"pool"`
	Token  uuid.UUID          `json:"token"`
	Key    string             `json:"key"`
	Mime   string             `json:"mime"`
	Object *connectors.Object `json:"object,omitempty"` // set once completed
}

func (p *sharedPool) partsRoot() string {
	base := p.staging
	if base == "" {
		base = os.TempDir()
	}
	return filepath.Join(base, "cloudrive-shared-multipart")
}

func writeSharedUpload(dir string, m sharedUpload) error {
	raw, err := json.Marshal(m)
	if err != nil {
		return err
	}
	tmp := filepath.Join(dir, "meta-"+uuid.NewString())
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(dir, "meta"))
}

func (p *sharedPool) upload(key, uploadID string) (string, sharedUpload, error) {
	var m sharedUpload
	id, err := uuid.Parse(uploadID)
	if err != nil {
		return "", m, connectors.ErrNoSuchUpload
	}
	dir := filepath.Join(p.partsRoot(), id.String())
	raw, err := os.ReadFile(filepath.Join(dir, "meta"))
	if errors.Is(err, os.ErrNotExist) {
		return "", m, connectors.ErrNoSuchUpload
	}
	if err != nil {
		return "", m, err
	}
	if err := json.Unmarshal(raw, &m); err != nil {
		return "", m, err
	}
	if m.Pool != p.pool || m.Key != key {
		return "", m, connectors.ErrNoSuchUpload
	}
	return dir, m, nil
}

func (p *sharedPool) CreateMultipartUpload(_ context.Context, key, contentType string) (connectors.MultipartInfo, error) {
	if _, name, err := sharedKey(key); err != nil || name == "" {
		return connectors.MultipartInfo{}, connectors.ErrInvalidPath
	}
	root, id := p.partsRoot(), uuid.New()
	old, _ := os.ReadDir(root)
	for _, e := range old { // abandoned uploads
		if info, err := e.Info(); err == nil && time.Since(info.ModTime()) > sharedPartsTTL {
			_ = os.RemoveAll(filepath.Join(root, e.Name()))
		}
	}
	dir := filepath.Join(root, id.String())
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return connectors.MultipartInfo{}, err
	}
	err := writeSharedUpload(dir, sharedUpload{Pool: p.pool, Token: uuid.New(), Key: key, Mime: contentType})
	return connectors.MultipartInfo{UploadID: id.String()}, err
}

// A part's name carries its MD5, so Complete can only pick the content that
// the client was told about, even while the part is being sent again.
func sharedPart(dir string, number int, etag string) string {
	return filepath.Join(dir, fmt.Sprintf("part-%05d-%s", number, etag))
}

func (p *sharedPool) UploadPart(_ context.Context, key, uploadID string, partNumber int, r io.Reader, size int64) (string, error) {
	dir, m, err := p.upload(key, uploadID)
	if err != nil {
		return "", err
	}
	if m.Object != nil {
		return "", connectors.ErrNoSuchUpload
	}
	if partNumber < 1 || partNumber > 10000 || size < 0 {
		return "", connectors.ErrInvalidPart
	}
	f, err := os.CreateTemp(dir, "tmp-*")
	if err != nil {
		return "", err
	}
	defer os.Remove(f.Name())
	defer f.Close()
	sum := md5.New()
	n, err := io.Copy(io.MultiWriter(f, sum), io.LimitReader(r, size+1))
	if err != nil {
		return "", err
	}
	if n != size {
		return "", io.ErrUnexpectedEOF
	}
	if err := f.Close(); err != nil {
		return "", err
	}
	etag := hex.EncodeToString(sum.Sum(nil))
	return etag, os.Rename(f.Name(), sharedPart(dir, partNumber, etag))
}

// sharedParts reads files one after the other and holds one of them open.
type sharedParts struct {
	paths []string
	file  *os.File
}

func (r *sharedParts) Read(b []byte) (int, error) {
	for {
		if r.file == nil {
			if len(r.paths) == 0 {
				return 0, io.EOF
			}
			f, err := os.Open(r.paths[0])
			if err != nil {
				return 0, err
			}
			r.file, r.paths = f, r.paths[1:]
		}
		n, err := r.file.Read(b)
		if err != io.EOF {
			return n, err
		}
		r.file.Close()
		r.file = nil
		if n > 0 {
			return n, nil
		}
	}
}

func (r *sharedParts) Close() error {
	if r.file == nil {
		return nil
	}
	return r.file.Close()
}

func (p *sharedPool) CompleteMultipartUpload(ctx context.Context, key, uploadID string, parts []connectors.CompletedPart) (connectors.Object, error) {
	dir, m, err := p.upload(key, uploadID)
	if err != nil {
		return connectors.Object{}, err
	}
	if m.Object != nil { // the first answer was lost
		return *m.Object, nil
	}
	var paths []string
	var size int64
	last := 0
	for _, part := range parts {
		etag := strings.ToLower(strings.Trim(part.ETag, `"`))
		if raw, err := hex.DecodeString(etag); err != nil || len(raw) != md5.Size || part.PartNumber <= last {
			return connectors.Object{}, connectors.ErrInvalidPart
		}
		path := sharedPart(dir, part.PartNumber, etag)
		info, err := os.Stat(path)
		if err != nil {
			return connectors.Object{}, connectors.ErrInvalidPart
		}
		last, size, paths = part.PartNumber, size+info.Size(), append(paths, path)
	}
	if len(paths) == 0 {
		return connectors.Object{}, connectors.ErrInvalidPart
	}
	body := &sharedParts{paths: paths}
	defer func() { body.Close() }()
	obj, err := p.write(ctx, sharedWrite{key: key, mime: m.Mime, body: body, size: size, token: m.Token, settle: true, rewind: func() io.Reader {
		body.Close()
		body = &sharedParts{paths: paths}
		return body
	}})
	if err != nil {
		return obj, err
	}
	m.Object = &obj
	if writeSharedUpload(dir, m) == nil {
		old, _ := filepath.Glob(filepath.Join(dir, "part-*"))
		for _, path := range old {
			_ = os.Remove(path)
		}
	}
	return obj, nil
}

func (p *sharedPool) AbortMultipartUpload(_ context.Context, key, uploadID string) error {
	dir, _, err := p.upload(key, uploadID)
	if err != nil {
		return err
	}
	return os.RemoveAll(dir)
}
