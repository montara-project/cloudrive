package s3gateway

import (
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	miniocreds "github.com/minio/minio-go/v7/pkg/credentials"
)

// A key limited to one bucket must not reach another bucket of its workspace.
func TestGatewayBucketKey(t *testing.T) {
	root, ws, ctx := localRoot(t), uuid.New(), t.Context()
	repos := newFakeRepos()
	dir := addLocalBucket(t, repos, ws, root, "mine", "app/")
	addLocalBucket(t, repos, ws, root, "private", "private/")
	if err := os.MkdirAll(filepath.Join(dir, "private"), 0o750); err != nil {
		t.Fatal(err)
	}
	secretFile := filepath.Join(dir, "private", "secret.txt")
	if err := os.WriteFile(secretFile, []byte("secret"), 0o600); err != nil {
		t.Fatal(err)
	}
	openAccess, openSecret := addAccessKey(t, repos, ws)
	access, secret := addAccessKey(t, repos, ws)
	repos.credentials[access].BucketID = uuid.NullUUID{UUID: repos.buckets["mine"].ID, Valid: true}

	host := strings.TrimPrefix(startGateway(t, repos), "http://")
	connect := func(access, secret string) *minio.Client {
		t.Helper()
		client, err := minio.New(host, &minio.Options{Creds: miniocreds.NewStaticV4(access, secret, ""), Region: "us-east-1", BucketLookup: minio.BucketLookupPath, MaxRetries: 1})
		if err != nil {
			t.Fatal(err)
		}
		return client
	}
	limited, open := connect(access, secret), connect(openAccess, openSecret)
	put := func(client *minio.Client, bucket, key string) error {
		_, err := client.PutObject(ctx, bucket, key, strings.NewReader("x"), 1, minio.PutObjectOptions{})
		return err
	}
	if err := put(limited, "mine", "a.txt"); err != nil {
		t.Fatal("own bucket:", err)
	}

	_, statErr := limited.StatObject(ctx, "private", "secret.txt", minio.StatObjectOptions{})
	_, copyErr := limited.CopyObject(ctx, minio.CopyDestOptions{Bucket: "mine", Object: "stolen.txt"}, minio.CopySrcOptions{Bucket: "private", Object: "secret.txt"})
	for name, err := range map[string]error{
		"stat":   statErr,
		"put":    put(limited, "private", "b.txt"),
		"delete": limited.RemoveObject(ctx, "private", "secret.txt", minio.RemoveObjectOptions{}),
		"copy":   copyErr,
		"list":   firstListError(ctx, limited, "private"),
		"bulk":   bulkDeleteError(ctx, limited, "private", "secret.txt"),
	} {
		if err == nil || minio.ToErrorResponse(err).StatusCode != 403 {
			t.Errorf("%s on another bucket: got %v, want 403", name, err)
		}
	}
	if _, err := os.Stat(secretFile); err != nil {
		t.Error("the other bucket lost a file:", err)
	}

	names := func(client *minio.Client) int {
		t.Helper()
		buckets, err := client.ListBuckets(ctx)
		if err != nil {
			t.Fatal(err)
		}
		return len(buckets)
	}
	if got := names(limited); got != 1 {
		t.Errorf("limited key lists %d buckets, want 1", got)
	}
	if got := names(open); got != 2 {
		t.Errorf("workspace key lists %d buckets, want 2", got)
	}
	dav := func(access, secret, path string) (int, string) {
		t.Helper()
		req, _ := http.NewRequestWithContext(ctx, "PROPFIND", "http://"+host+DavPath+path, nil)
		req.SetBasicAuth(access, secret)
		req.Header.Set("Depth", "1")
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		body, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, string(body)
	}
	if status, body := dav(access, secret, "/"); status != 207 || !strings.Contains(body, "/mine/") || strings.Contains(body, "private") {
		t.Errorf("limited key over WebDAV: %d %s", status, body)
	}
	if status, _ := dav(access, secret, "/private/"); status != 404 {
		t.Errorf("another bucket over WebDAV: got %d, want 404", status)
	}
	if status, body := dav(openAccess, openSecret, "/"); status != 207 || !strings.Contains(body, "/private/") {
		t.Errorf("workspace key over WebDAV: %d %s", status, body)
	}
	if err := put(open, "private", "ok.txt"); err != nil {
		t.Error("workspace key:", err)
	}
}

func firstListError(ctx context.Context, client *minio.Client, bucket string) error {
	for object := range client.ListObjects(ctx, bucket, minio.ListObjectsOptions{}) {
		return object.Err
	}
	return nil
}

func bulkDeleteError(ctx context.Context, client *minio.Client, bucket, key string) error {
	objects := make(chan minio.ObjectInfo, 1)
	objects <- minio.ObjectInfo{Key: key}
	close(objects)
	for failed := range client.RemoveObjects(ctx, bucket, objects, minio.RemoveObjectsOptions{}) {
		return failed.Err
	}
	return nil
}
