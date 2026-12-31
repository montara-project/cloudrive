package s3gateway

import (
	"bytes"
	"encoding/xml"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"cloudrive/api/internal/models"

	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	miniocreds "github.com/minio/minio-go/v7/pkg/credentials"
	"github.com/minio/minio-go/v7/pkg/signer"
)

// addLocalBucket maps a bucket to a folder on this disk and returns the folder.
func addLocalBucket(t *testing.T, repos *fakeRepos, ws uuid.UUID, root, name, prefix string) string {
	t.Helper()
	dir := filepath.Join(root, "acc-"+ws.String())
	if err := os.MkdirAll(dir, 0o750); err != nil {
		t.Fatal(err)
	}
	bucket := addS3BucketMapping(t, repos, ws, name, "", "")
	bucket.RootPrefix = prefix
	account := repos.accounts[bucket.StorageAccountID.UUID]
	repos.providers[account.ProviderID] = &models.Provider{ID: account.ProviderID, Protocol: "local", Slug: "local"}
	repos.credsJSON[account.ID] = fmt.Sprintf(`{"subfolder":"acc-%s"}`, ws)
	return dir
}

func localRoot(t *testing.T) string {
	t.Helper()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("LOCAL_STORAGE_ROOT", root)
	return root
}

func TestGatewaySyncOperations(t *testing.T) {
	root, ws, other, ctx := localRoot(t), uuid.New(), uuid.New(), t.Context()
	repos := newFakeRepos()
	access, secret := addAccessKey(t, repos, ws)
	dir := addLocalBucket(t, repos, ws, root, "mine", "inside/")
	addLocalBucket(t, repos, other, root, "foreign", "")
	for _, name := range []string{"outside.txt", "../acc-" + other.String() + "/theirs.txt"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("secret"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	base := startGateway(t, repos)
	client, err := minio.New(strings.TrimPrefix(base, "http://"), &minio.Options{
		Creds: miniocreds.NewStaticV4(access, secret, ""), Region: "us-east-1", BucketLookup: minio.BucketLookupPath, MaxRetries: 1,
	})
	if err != nil {
		t.Fatal(err)
	}
	put := func(key, body string) {
		t.Helper()
		if _, err := client.PutObject(ctx, "mine", key, strings.NewReader(body), int64(len(body)), minio.PutObjectOptions{}); err != nil {
			t.Fatal(key, err)
		}
	}
	list := func(opts minio.ListObjectsOptions) (keys []string) {
		t.Helper()
		for o := range client.ListObjects(ctx, "mine", opts) {
			if o.Err != nil {
				t.Fatal(o.Err)
			}
			keys = append(keys, o.Key)
		}
		slices.Sort(keys) // minio-go puts folders last on each page
		return keys
	}

	// do sends what minio-go would not.
	do := func(method, path, body, hash string) (int, string) {
		t.Helper()
		req, err := http.NewRequest(method, base+path, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		if hash == "" {
			hash = "UNSIGNED-PAYLOAD"
		}
		req.Header.Set("X-Amz-Content-Sha256", hash)
		res, err := http.DefaultClient.Do(signer.SignV4(*req, access, secret, "", "us-east-1"))
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		out, _ := io.ReadAll(res.Body)
		return res.StatusCode, string(out)
	}

	names := []string{"a b.txt", "deep/er/ä+b&c.txt", "deep/x%20y.txt", "z<1>.txt"}
	for _, name := range names {
		put(name, name)
	}
	if body, err := os.ReadFile(filepath.Join(dir, "inside", "a b.txt")); err != nil || string(body) != "a b.txt" {
		t.Fatal("stored under another name", string(body), err)
	}
	for _, v1 := range []bool{false, true} {
		for _, limit := range []int{0, 1, 3} {
			if got := list(minio.ListObjectsOptions{Recursive: true, UseV1: v1, MaxKeys: limit}); !slices.Equal(got, names) {
				t.Errorf("v1 %v limit %d: %q", v1, limit, got)
			}
			if got := list(minio.ListObjectsOptions{UseV1: v1, MaxKeys: limit}); !slices.Equal(got, []string{"a b.txt", "deep/", "z<1>.txt"}) {
				t.Errorf("v1 %v limit %d by folder: %q", v1, limit, got)
			}
		}
		if got := list(minio.ListObjectsOptions{Recursive: true, UseV1: v1, StartAfter: "deep/er/ä+b&c.txt"}); !slices.Equal(got, names[2:]) {
			t.Errorf("v1 %v start after: %q", v1, got)
		}
	}

	copyTo := func(key, bucket, source string) error {
		_, err := client.CopyObject(ctx, minio.CopyDestOptions{Bucket: "mine", Object: key}, minio.CopySrcOptions{Bucket: bucket, Object: source})
		return err
	}
	if err := copyTo("copy/ü.txt", "mine", "deep/er/ä+b&c.txt"); err != nil {
		t.Fatal(err)
	}
	if err := copyTo("a b.txt", "mine", "a b.txt"); err != nil {
		t.Fatal("copy onto itself", err)
	}
	for key, want := range map[string]string{"copy/ü.txt": "deep/er/ä+b&c.txt", "a b.txt": "a b.txt"} {
		o, err := client.GetObject(ctx, "mine", key, minio.GetObjectOptions{})
		if err != nil {
			t.Fatal(err)
		}
		if body, err := io.ReadAll(o); err != nil || string(body) != want {
			t.Errorf("%s holds %q, %v", key, body, err)
		}
	}
	for _, source := range [][2]string{{"foreign", "theirs.txt"}, {"mine", "../outside.txt"}, {"mine", "outside.txt"}} {
		if err := copyTo("stolen", source[0], source[1]); err == nil {
			t.Error("copied", source)
		}
	}

	// Subresources must not act on the object itself.
	for path, want := range map[string]int{"DELETE /mine/a%20b.txt?tagging": 501, "PUT /mine/a%20b.txt?acl": 501, "GET /mine/a%20b.txt?attributes": 501, "GET /mine/a%20b.txt?tagging": 200, "GET /mine/none?tagging": 404, "PUT /mine": 409, "PUT /new-bucket": 403, "PUT /mine?policy": 501, "DELETE /mine/a%20b.txt?versionId=1": 501} {
		method, target, _ := strings.Cut(path, " ")
		if status, out := do(method, target, "", ""); status != want || strings.Contains(out, ">a b.txt<") {
			t.Errorf("%s: %d %s", path, status, out)
		}
	}
	if body, err := os.ReadFile(filepath.Join(dir, "inside", "a b.txt")); err != nil || string(body) != "a b.txt" {
		t.Fatal(string(body), err)
	}

	// A folder is no object, and a condition that is not checked must fail.
	for _, folder := range []string{"/mine/deep", "/mine/deep/"} {
		if status, out := do("DELETE", folder, "", ""); status != 204 {
			t.Fatal(folder, status, out)
		}
	}
	create := minio.PutObjectOptions{}
	create.SetMatchETagExcept("*")
	if _, err := client.PutObject(ctx, "mine", "a b.txt", strings.NewReader("lost"), 4, create); minio.ToErrorResponse(err).Code != "NotImplemented" {
		t.Fatal(err)
	}
	create.PartSize = 5 << 20
	if _, err := client.PutObject(ctx, "mine", "a b.txt", bytes.NewReader(make([]byte, 6<<20)), 6<<20, create); minio.ToErrorResponse(err).Code != "NotImplemented" {
		t.Fatal("multipart", err)
	}
	if got := list(minio.ListObjectsOptions{Recursive: true, Prefix: "deep/"}); len(got) != 2 {
		t.Fatalf("a folder was deleted: %q", got)
	}
	if body, _ := os.ReadFile(filepath.Join(dir, "inside", "a b.txt")); string(body) != "a b.txt" {
		t.Fatalf("overwritten with %q", body)
	}

	// Uploads its parts in parallel.
	big := randBytes(17 << 20)
	if _, err := client.PutObject(ctx, "mine", "big.bin", bytes.NewReader(big), int64(len(big)), minio.PutObjectOptions{PartSize: 5 << 20, NumThreads: 4}); err != nil {
		t.Fatal(err)
	}
	if got, err := os.ReadFile(filepath.Join(dir, "inside", "big.bin")); err != nil || !bytes.Equal(got, big) {
		t.Fatal("multipart content", len(got), err)
	}

	remove := `<Delete><Object><Key>a b.txt</Key></Object><Object><Key>deep</Key></Object><Object><Key>deep/er/ä+b&amp;c.txt</Key></Object><Object><Key>../outside.txt</Key></Object><Object><Key>never/was</Key></Object></Delete>`
	if status, _ := do("POST", "/mine?delete", remove, strings.Repeat("0", 64)); status != 400 {
		t.Fatal("a changed body was accepted", status)
	}
	status, out := do("POST", "/mine?delete", remove, "")
	var result deleteResult
	if err := xml.Unmarshal([]byte(out), &result); status != 200 || err != nil || len(result.Deleted) != 4 || len(result.Errors) != 1 || result.Errors[0].Key != "../outside.txt" {
		t.Fatal(status, out, err)
	}
	if got := list(minio.ListObjectsOptions{Recursive: true}); !slices.Equal(got, []string{"big.bin", "copy/ü.txt", "deep/x%20y.txt", "z<1>.txt"}) {
		t.Fatalf("left after delete: %q", got)
	}
	if _, err := os.Stat(filepath.Join(dir, "outside.txt")); err != nil {
		t.Fatal(err)
	}

	for path, want := range map[string]int{
		"/mine?location": 200, "/mine?versioning": 200, "/mine?uploads": 200, "/mine?list-type=2&max-keys=0": 200,
		"/mine?acl": 501, "/mine?versions": 501, "/mine?policy": 501, "/mine?max-keys=-1": 400, "/foreign?location": 403,
	} {
		status, out := do("GET", path, "", "")
		if status != want || status == 200 && strings.Contains(out, "big.bin") {
			t.Errorf("%s: %d %s", path, status, out)
		}
	}
	if _, out := do("GET", "/mine?encoding-type=url&prefix="+url.QueryEscape("copy/ü"), "", ""); !strings.Contains(out, "<Key>copy/%C3%BC.txt</Key>") {
		t.Fatal(out)
	}
}
