package s3gateway

import (
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"cloudrive/api/internal/models"

	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	miniocreds "github.com/minio/minio-go/v7/pkg/credentials"
)

// A bucket on one account must not reach the pool files stored there.
func TestGatewayHidesVirtualBlobs(t *testing.T) {
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("LOCAL_STORAGE_ROOT", root)
	blob := "cloudrive-" + uuid.NewString()
	dir := filepath.Join(root, "acc")
	if err := os.Mkdir(dir, 0o750); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{blob, "mine.txt"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("data"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	ws := uuid.New()
	repos := newFakeRepos()
	access, secret := addAccessKey(t, repos, ws)
	bucket := addS3BucketMapping(t, repos, ws, "local-bucket", "", "")
	account := repos.accounts[bucket.StorageAccountID.UUID]
	repos.providers[account.ProviderID] = &models.Provider{ID: account.ProviderID, Protocol: "local", Slug: "local"}
	repos.credsJSON[account.ID] = `{"subfolder":"acc"}`

	client, err := minio.New(strings.TrimPrefix(startGateway(t, repos), "http://"), &minio.Options{
		Creds: miniocreds.NewStaticV4(access, secret, ""), Region: "us-east-1", BucketLookup: minio.BucketLookupPath,
	})
	if err != nil {
		t.Fatal(err)
	}
	ctx := t.Context()
	var keys []string
	for o := range client.ListObjects(ctx, "local-bucket", minio.ListObjectsOptions{Recursive: true}) {
		if o.Err != nil {
			t.Fatal(o.Err)
		}
		keys = append(keys, o.Key)
	}
	if len(keys) != 1 || keys[0] != "mine.txt" {
		t.Fatal(keys)
	}
	for _, key := range []string{blob, strings.ToUpper(blob)} {
		_, err = client.PutObject(ctx, "local-bucket", key, strings.NewReader("evil"), 4, minio.PutObjectOptions{})
		if minio.ToErrorResponse(err).StatusCode != 403 {
			t.Error("put", key, err)
		}
		if err = client.RemoveObject(ctx, "local-bucket", key, minio.RemoveObjectOptions{}); minio.ToErrorResponse(err).StatusCode != 403 {
			t.Error("delete", key, err)
		}
		if _, err = client.StatObject(ctx, "local-bucket", key, minio.StatObjectOptions{}); err == nil {
			t.Error("stat", key)
		}
		if o, err := client.GetObject(ctx, "local-bucket", key, minio.GetObjectOptions{}); err == nil {
			if _, err = io.ReadAll(o); err == nil {
				t.Error("get", key)
			}
		}
	}
	if b, err := os.ReadFile(filepath.Join(dir, blob)); err != nil || string(b) != "data" {
		t.Fatal(string(b), err)
	}
	if err = client.RemoveObject(ctx, "local-bucket", "mine.txt", minio.RemoveObjectOptions{}); err != nil {
		t.Fatal(err)
	}
}
