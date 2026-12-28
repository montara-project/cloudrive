package s3gateway

import (
	"bytes"
	"context"
	"errors"
	"io"
	"maps"
	"slices"
	"strings"
	"testing"

	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	miniocreds "github.com/minio/minio-go/v7/pkg/credentials"
	"net"
)

// memPool is a pool connector in memory. err answers every call.
type memPool struct {
	connectors.Connector
	files map[string]string
	err   error
}

func (m *memPool) StatObject(_ context.Context, key string) (connectors.Object, error) {
	body, ok := m.files[key]
	if m.err != nil || !ok {
		return connectors.Object{}, errors.Join(m.err, map[bool]error{false: connectors.ErrMissing}[ok || m.err != nil])
	}
	return connectors.Object{Key: key, Size: int64(len(body)), ETag: "e"}, nil
}

func (m *memPool) GetObject(ctx context.Context, key string) (io.ReadCloser, connectors.Object, error) {
	o, err := m.StatObject(ctx, key)
	return io.NopCloser(strings.NewReader(m.files[key])), o, err
}

func (m *memPool) PutObject(_ context.Context, key string, r io.Reader, size int64, _ string) (connectors.Object, error) {
	body, err := io.ReadAll(r)
	if m.err != nil || err != nil || int64(len(body)) != size {
		return connectors.Object{}, errors.Join(m.err, err)
	}
	m.files[key] = string(body)
	return connectors.Object{Key: key, ETag: "e"}, nil
}

func (m *memPool) CreateObject(ctx context.Context, key string, r io.Reader, size int64, mime, token string) (connectors.Object, error) {
	if _, ok := m.files[key]; ok || token == "" {
		return connectors.Object{}, connectors.ErrCollision
	}
	return m.PutObject(ctx, key, r, size, mime)
}

func (m *memPool) DeleteObject(_ context.Context, key string) error {
	if _, ok := m.files[key]; m.err == nil && !ok {
		return connectors.ErrMissing
	}
	delete(m.files, key)
	return m.err
}

func TestGatewayPoolBucket(t *testing.T) {
	ctx, ws, pool := t.Context(), uuid.New(), &memPool{files: map[string]string{}}
	repos := newFakeRepos()
	key, secret := addAccessKey(t, repos, ws)
	foreignKey, foreignSecret := addAccessKey(t, repos, uuid.New())
	user := uuid.New()
	repos.credentials[key].UserID = user
	repos.buckets["pool-bucket"] = &models.S3Bucket{ID: uuid.New(), WorkspaceID: ws, Name: "pool-bucket", RootPrefix: "s3/", VirtualPoolID: uuid.NullUUID{UUID: uuid.New(), Valid: true}}
	var openErr error
	app := fiber.New(fiber.Config{StreamRequestBody: true})
	Register(app, &Service{Repos: repos, Pool: func(_ context.Context, b *models.S3Bucket, u uuid.UUID) (connectors.Connector, error) {
		if b.WorkspaceID != ws || u != user {
			t.Error("wrong pool scope")
		}
		return pool, openErr
	}})
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	go func() { _ = app.Listener(ln) }()
	t.Cleanup(func() { _ = app.Shutdown() })
	connect := func(key, secret string) *minio.Client {
		c, err := minio.New(ln.Addr().String(), &minio.Options{Creds: miniocreds.NewStaticV4(key, secret, ""), BucketLookup: minio.BucketLookupPath, Region: "us-east-1", MaxRetries: 1})
		if err != nil {
			t.Fatal(err)
		}
		return c
	}
	c := connect(key, secret)
	status := func(err error) int { return minio.ToErrorResponse(err).StatusCode }
	put := func(name, body string, opts minio.PutObjectOptions) error {
		_, err := c.PutObject(ctx, "pool-bucket", name, bytes.NewReader([]byte(body)), int64(len(body)), opts)
		return err
	}
	if err := put("my docs/ä+b.txt", "body", minio.PutObjectOptions{}); err != nil {
		t.Fatal(err)
	}
	if got := slices.Collect(maps.Keys(pool.files)); len(got) != 1 || got[0] != "s3/my docs/ä+b.txt" {
		t.Fatalf("stored as %q", got)
	}
	r, err := c.GetObject(ctx, "pool-bucket", "my docs/ä+b.txt", minio.GetObjectOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if body, err := io.ReadAll(r); err != nil || string(body) != "body" {
		t.Fatalf("%q %v", body, err)
	}
	only := minio.PutObjectOptions{}
	only.SetMatchETagExcept("*")
	if err := put("my docs/ä+b.txt", "other", only); status(err) != 412 || pool.files["s3/my docs/ä+b.txt"] != "body" {
		t.Fatal("create only", err, pool.files)
	}
	if err := put("new", "x", only); err != nil {
		t.Fatal(err)
	}
	match := minio.PutObjectOptions{}
	match.SetMatchETag("abc")
	if err := put("new", "y", match); status(err) != 501 || pool.files["s3/new"] != "x" {
		t.Fatal("condition was ignored", err)
	}
	if _, err := c.CopyObject(ctx, minio.CopyDestOptions{Bucket: "pool-bucket", Object: "new"}, minio.CopySrcOptions{Bucket: "pool-bucket", Object: "my docs/ä+b.txt"}); err == nil || pool.files["s3/new"] != "x" {
		t.Fatal("copy emptied the object", err)
	}
	if err := put("a/%2e%2e/%2e%2e/x", "x", minio.PutObjectOptions{}); err != nil && status(err) != 400 {
		t.Fatal(err)
	}
	for name := range pool.files {
		if strings.Contains(name, "..") {
			t.Fatal("left the root prefix:", name)
		}
	}
	stat := func() int {
		_, err := c.StatObject(ctx, "pool-bucket", "new", minio.StatObjectOptions{})
		return status(err)
	}
	for want, err := range map[int]error{503: connectors.ErrPoolUnavailable, 403: connectors.ErrDenied, 409: connectors.ErrAmbiguousPath, 507: connectors.ErrPoolStorageFull, 500: errors.New("socket closed")} {
		if pool.err = err; stat() != want {
			t.Fatalf("%v answered %d, want %d", err, stat(), want)
		}
		if err := c.RemoveObject(ctx, "pool-bucket", "new", minio.RemoveObjectOptions{}); err == nil {
			t.Fatal("delete hid a failure")
		}
		pool.files["s3/new"] = "x"
	}
	pool.err = nil
	for range 2 { // a missing key is no error
		if err := c.RemoveObject(ctx, "pool-bucket", "new", minio.RemoveObjectOptions{}); err != nil {
			t.Fatal(err)
		}
	}
	if stat() != 404 {
		t.Fatal("a real miss is 404")
	}
	if openErr = apperr.ErrNotFound; stat() != 403 {
		t.Fatal("a lost pool must not look like a missing file")
	}
	openErr = nil
	if _, err := connect(foreignKey, foreignSecret).StatObject(ctx, "pool-bucket", "new", minio.StatObjectOptions{}); status(err) != 403 {
		t.Fatal("foreign workspace", err)
	}
}
