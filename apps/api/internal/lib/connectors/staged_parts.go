package connectors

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

	"github.com/google/uuid"
)

// PartStore keeps multipart parts on the gateway's disk until Complete.
// shortcut: replicas need a shared S3_STAGING_DIR, see docs/s3-gateway.md.
type PartStore struct{ root string }

const stagedPartsTTL = 7 * 24 * time.Hour

func NewPartStore(staging, name string) PartStore {
	if staging == "" {
		staging = os.TempDir()
	}
	return PartStore{filepath.Join(staging, name)}
}

// Create starts an upload described by meta and drops abandoned ones.
func (s PartStore) Create(meta any) (string, error) {
	old, _ := os.ReadDir(s.root)
	for _, e := range old {
		if info, err := e.Info(); err == nil && time.Since(info.ModTime()) > stagedPartsTTL {
			_ = os.RemoveAll(filepath.Join(s.root, e.Name()))
		}
	}
	id := uuid.NewString()
	dir := filepath.Join(s.root, id)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	return id, s.save(dir, meta)
}

func (s PartStore) save(dir string, meta any) error {
	raw, err := json.Marshal(meta)
	if err != nil {
		return err
	}
	tmp := filepath.Join(dir, "meta-"+uuid.NewString())
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(dir, "meta"))
}

// Load reads meta back and returns the folder of the upload.
func (s PartStore) Load(uploadID string, meta any) (string, error) {
	id, err := uuid.Parse(uploadID)
	if err != nil {
		return "", ErrNoSuchUpload
	}
	dir := filepath.Join(s.root, id.String())
	raw, err := os.ReadFile(filepath.Join(dir, "meta"))
	if errors.Is(err, os.ErrNotExist) {
		return "", ErrNoSuchUpload
	}
	if err != nil {
		return "", err
	}
	return dir, json.Unmarshal(raw, meta)
}

// Finish stores the final meta, so a repeated Complete can be answered, and
// frees the parts.
func (s PartStore) Finish(dir string, meta any) {
	if s.save(dir, meta) != nil {
		return
	}
	old, _ := filepath.Glob(filepath.Join(dir, "part-*"))
	for _, path := range old {
		_ = os.Remove(path)
	}
}

// Remove forgets an upload.
func (s PartStore) Remove(dir string) error { return os.RemoveAll(dir) }

// A part's name carries its MD5, so Complete can only pick the content that
// the client was told about, even while the part is being sent again.
func stagedPart(dir string, number int, etag string) string {
	return filepath.Join(dir, fmt.Sprintf("part-%05d-%s", number, etag))
}

// SavePart stores one part and returns its MD5.
func SavePart(dir string, number int, r io.Reader, size int64) (string, error) {
	if number < 1 || number > 10000 || size < 0 {
		return "", ErrInvalidPart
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
	return etag, os.Rename(f.Name(), stagedPart(dir, number, etag))
}

// StagedParts reads files one after the other and holds one of them open.
type StagedParts struct {
	Size  int64
	paths []string
	next  int
	file  *os.File
}

// OpenParts checks the list that the client completes with.
func OpenParts(dir string, parts []CompletedPart) (*StagedParts, error) {
	body := &StagedParts{}
	last := 0
	for _, part := range parts {
		etag := strings.ToLower(strings.Trim(part.ETag, `"`))
		if raw, err := hex.DecodeString(etag); err != nil || len(raw) != md5.Size || part.PartNumber <= last {
			return nil, ErrInvalidPart
		}
		path := stagedPart(dir, part.PartNumber, etag)
		info, err := os.Stat(path)
		if err != nil {
			return nil, ErrInvalidPart
		}
		last, body.Size, body.paths = part.PartNumber, body.Size+info.Size(), append(body.paths, path)
	}
	if len(body.paths) == 0 {
		return nil, ErrInvalidPart
	}
	return body, nil
}

func (r *StagedParts) Read(b []byte) (int, error) {
	for {
		if r.file == nil {
			if r.next == len(r.paths) {
				return 0, io.EOF
			}
			f, err := os.Open(r.paths[r.next])
			if err != nil {
				return 0, err
			}
			r.file = f
			r.next++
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

// Rewind starts again at the first byte.
func (r *StagedParts) Rewind() {
	r.Close()
	r.next = 0
}

func (r *StagedParts) Close() error {
	if r.file == nil {
		return nil
	}
	err := r.file.Close()
	r.file = nil
	return err
}

// noMultipart is for connectors whose uploads the gateway stages, see gatewayTree.
type noMultipart struct{}

func (noMultipart) CreateMultipartUpload(context.Context, string, string) (MultipartInfo, error) {
	return MultipartInfo{}, ErrNotSupported
}
func (noMultipart) UploadPart(context.Context, string, string, int, io.Reader, int64) (string, error) {
	return "", ErrNotSupported
}
func (noMultipart) CompleteMultipartUpload(context.Context, string, string, []CompletedPart) (Object, error) {
	return Object{}, ErrNotSupported
}
func (noMultipart) AbortMultipartUpload(context.Context, string, string) error {
	return ErrNotSupported
}
