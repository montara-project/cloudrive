package s3gateway

import (
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	miniocreds "github.com/minio/minio-go/v7/pkg/credentials"
)

// An outage must not read as a bad key or a missing bucket.
func TestGatewayOutageIsNotARefusal(t *testing.T) {
	ws, repos := uuid.New(), newFakeRepos()
	addLocalBucket(t, repos, ws, localRoot(t), "files", "")
	access, secret := addAccessKey(t, repos, ws)
	host := strings.TrimPrefix(startGateway(t, repos), "http://")
	status := func(access, bucket, down string) int {
		t.Helper()
		repos.mu.Lock()
		repos.down = down
		repos.mu.Unlock()
		client, err := minio.New(host, &minio.Options{Creds: miniocreds.NewStaticV4(access, secret, ""), Region: "us-east-1", BucketLookup: minio.BucketLookupPath, MaxRetries: 1})
		if err != nil {
			t.Fatal(err)
		}
		return minio.ToErrorResponse(firstListError(t.Context(), client, bucket)).StatusCode
	}
	for _, down := range []string{"key", "bucket", "account"} {
		if got := status(access, "files", down); got != 500 {
			t.Errorf("%s lookup down: got %d, want 500", down, got)
		}
	}
	if got := status("CRUNKNOWNKEY00000", "files", ""); got != 403 {
		t.Errorf("unknown key: got %d, want 403", got)
	}
	if got := status(access, "absent", ""); got != 404 {
		t.Errorf("unknown bucket: got %d, want 404", got)
	}
}
