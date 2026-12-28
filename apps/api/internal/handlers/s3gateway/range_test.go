package s3gateway

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/minio/minio-go/v7/pkg/signer"
)

// One bucket is read by skipping, the other through native ranges.
func TestGatewayRange(t *testing.T) {
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("LOCAL_STORAGE_ROOT", root)
	if err := os.Mkdir(filepath.Join(root, "acc"), 0o750); err != nil {
		t.Fatal(err)
	}
	for name, body := range map[string]string{"file": "0123456789", "empty": ""} {
		if err := os.WriteFile(filepath.Join(root, "acc", name), []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	local, err := connectors.NewLocalConnector(connectors.Credentials{"subfolder": "acc"})
	if err != nil {
		t.Fatal(err)
	}
	ws, repos := uuid.New(), newFakeRepos()
	key, secret := addAccessKey(t, repos, ws)
	pools := map[string]connectors.Connector{
		"skip-bucket":   &memPool{files: map[string]string{"file": "0123456789", "empty": ""}},
		"native-bucket": connectors.WithoutVirtualBlobs(local),
	}
	for name := range pools {
		repos.buckets[name] = &models.S3Bucket{WorkspaceID: ws, Name: name, VirtualPoolID: uuid.NullUUID{UUID: uuid.New(), Valid: true}}
	}
	app := fiber.New()
	Register(app, &Service{Repos: repos, Pool: func(_ context.Context, b *models.S3Bucket, _ uuid.UUID) (connectors.Connector, error) {
		return pools[b.Name], nil
	}})
	do := func(method, path string, header map[string]string) (*http.Response, string) {
		t.Helper()
		req := httptest.NewRequest(method, "http://gateway.test/"+path, nil)
		req.Header.Set("X-Amz-Content-Sha256", "UNSIGNED-PAYLOAD")
		for k, v := range header {
			req.Header.Set(k, v)
		}
		req = signer.SignV4(*req, key, secret, "", "us-east-1")
		res, err := app.Test(req, fiber.TestConfig{Timeout: 10 * time.Second})
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		body, err := io.ReadAll(res.Body)
		if err != nil {
			t.Fatal(err)
		}
		return res, string(body)
	}
	for bucket := range pools {
		_, etagBody := do("GET", bucket+"/file", nil)
		full, _ := do("HEAD", bucket+"/file", map[string]string{"Range": "bytes=0-1"})
		etag := full.Header.Get("ETag")
		if etagBody != "0123456789" || full.StatusCode != 200 || full.ContentLength != 10 || full.Header.Get("Accept-Ranges") != "bytes" {
			t.Fatal(bucket, etagBody, full.StatusCode, full.ContentLength)
		}
		for _, tc := range []struct {
			file, span, ifRange string
			status              int
			body, content       string
		}{
			{"file", "bytes=2-4", "", 206, "234", "bytes 2-4/10"},
			{"file", "bytes=0-0", "", 206, "0", "bytes 0-0/10"},
			{"file", "bytes=7-", "", 206, "789", "bytes 7-9/10"},
			{"file", "bytes=8-99", "", 206, "89", "bytes 8-9/10"},
			{"file", "bytes=-3", "", 206, "789", "bytes 7-9/10"},
			{"file", "bytes=-99", "", 206, "0123456789", "bytes 0-9/10"},
			{"file", "bytes=2-4", etag, 206, "234", "bytes 2-4/10"},
			{"file", "bytes=2-4", `"other"`, 200, "0123456789", ""},
			{"file", "bytes=10-", "", 416, "", "bytes */10"},
			{"file", "bytes=-0", "", 416, "", "bytes */10"},
			{"empty", "bytes=0-", "", 416, "", "bytes */0"},
			{"file", "bytes=4-2", "", 200, "0123456789", ""},
			{"file", "bytes=0-1,4-5", "", 200, "0123456789", ""},
			{"file", "bytes=-", "", 200, "0123456789", ""},
			{"file", "lines=1-2", "", 200, "0123456789", ""},
			{"none", "bytes=0-1", "", 404, "", ""},
		} {
			header := map[string]string{"Range": tc.span}
			if tc.ifRange != "" {
				header["If-Range"] = tc.ifRange
			}
			res, body := do("GET", bucket+"/"+tc.file, header)
			if res.StatusCode != tc.status || res.Header.Get("Content-Range") != tc.content || tc.status < 300 && (body != tc.body || res.ContentLength != int64(len(tc.body))) {
				t.Errorf("%s %+v: got %d %q %q length %d", bucket, tc, res.StatusCode, res.Header.Get("Content-Range"), body, res.ContentLength)
			}
		}
		if res, _ := do("GET", bucket+"/file", map[string]string{"Range": "bytes=2-4", "If-Match": `"old"`}); res.StatusCode != 412 {
			t.Error("mixed two versions", res.StatusCode)
		}
		if res, body := do("GET", bucket+"/file", map[string]string{"If-Match": etag}); res.StatusCode != 200 || body != "0123456789" {
			t.Error("same version refused", res.StatusCode)
		}
	}
}

func TestGatewayRejectsUnauthenticatedReads(t *testing.T) {
	repositories := newFakeRepos()
	key, _ := addAccessKey(t, repositories, uuid.New())
	app := fiber.New()
	Register(app, &Service{Repos: repositories})
	for _, signed := range []bool{false, true} {
		req := httptest.NewRequest(http.MethodGet, "http://gateway.test/", nil)
		if signed {
			req.Header.Set("X-Amz-Content-Sha256", "UNSIGNED-PAYLOAD")
			req = signer.SignV4(*req, key, "wrong", "", "us-east-1")
		}
		res, err := app.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != http.StatusForbidden {
			t.Fatalf("signed=%t: got %d, want 403", signed, res.StatusCode)
		}
	}
}
