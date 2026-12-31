package s3gateway

import (
	"bytes"
	"io/fs"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"cloudrive/api/internal/models"

	"github.com/google/uuid"
)

// TestRealClients runs aws-cli and rclone in Docker against the gateway.
// See "Test with real clients" in docs/s3-gateway.md.
func TestRealClients(t *testing.T) {
	if os.Getenv("TEST_S3_CLIENTS") == "" {
		t.Skip("TEST_S3_CLIENTS is not set")
	}
	repos, ws, root := newFakeRepos(), uuid.New(), localRoot(t)
	access, secret := addAccessKey(t, repos, ws)
	addLocalBucket(t, repos, ws, root, "local-bucket", "some/prefix/")
	buckets := []string{"local-bucket"}
	if backend := os.Getenv("TEST_S3_BACKEND"); backend != "" {
		b := addS3BucketMapping(t, repos, ws, "s3-bucket", "clients", backend)
		b.RootPrefix = ws.String() + "/"
		repos.providers[repos.accounts[b.StorageAccountID.UUID].ProviderID] = &models.Provider{Protocol: "s3_compatible", Slug: "s3"}
		buckets = append(buckets, "s3-bucket")
	}
	endpoint := strings.Replace(startGateway(t, repos), "127.0.0.1", "host.docker.internal", 1)
	for _, bucket := range buckets {
		for _, client := range []string{"aws", "rclone"} {
			t.Run(bucket+"/"+client, func(t *testing.T) {
				t.Parallel()
				clientScenario(t, client, endpoint, bucket, access, secret)
			})
		}
	}
}

func clientScenario(t *testing.T, client, endpoint, bucket, access, secret string) {
	work, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	src, down := filepath.Join(work, "src"), filepath.Join(work, "down")
	write := func(name string, body []byte) {
		t.Helper()
		path := filepath.Join(src, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, body, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("a b.txt", []byte("spaces"))
	write("a-b.txt", []byte("sorts before a/"))
	write("a/deep/ä+c&d.txt", []byte("unicode"))
	write("a/empty", nil)
	write("big.bin", randBytes(21<<20))
	for i := range 25 {
		write("many/"+strings.Repeat("x", i+1), []byte{byte(i)})
	}

	run := func(args ...string) string {
		t.Helper()
		docker := []string{"run", "--rm", "--add-host", "host.docker.internal:host-gateway", "-v", work + ":/w", "-e", "AWS_ACCESS_KEY_ID=" + access, "-e", "AWS_SECRET_ACCESS_KEY=" + secret}
		if client == "aws" {
			docker = append(docker, "-e", "AWS_DEFAULT_REGION=us-east-1", "-e", "AWS_ENDPOINT_URL="+endpoint, "amazon/aws-cli")
		} else {
			for k, v := range map[string]string{"TYPE": "s3", "PROVIDER": "Other", "ENV_AUTH": "true", "ENDPOINT": endpoint, "REGION": "us-east-1", "FORCE_PATH_STYLE": "true"} {
				docker = append(docker, "-e", "RCLONE_CONFIG_CR_"+k+"="+v)
			}
			docker = append(docker, "rclone/rclone", "-v", "--s3-list-chunk", "7", "--retries", "1")
		}
		out, err := exec.Command("docker", append(docker, args...)...).CombinedOutput()
		if err != nil {
			t.Fatalf("%s %q: %v\n%s", client, args, err, out)
		}
		return string(out)
	}
	remote := map[string]string{"aws": "s3://" + bucket + "/aws", "rclone": "cr:" + bucket + "/rclone"}[client]
	var log string
	sync := func(from, to string) (copied, deleted int) {
		t.Helper()
		if client == "aws" {
			out := run("s3", "sync", "--delete", "--no-progress", from, to)
			log = out
			return strings.Count(out, "upload: ") + strings.Count(out, "download: "), strings.Count(out, "delete: ")
		}
		out := run("sync", "--update", "--use-server-modtime", from, to)
		log = out
		return strings.Count(out, ": Copied ("), strings.Count(out, ": Deleted")
	}
	expect := func(step string, wantCopied, wantDeleted, copied, deleted int) {
		t.Helper()
		if copied != wantCopied || deleted != wantDeleted {
			t.Fatalf("%s: copied %d and deleted %d, want %d and %d\n%s", step, copied, deleted, wantCopied, wantDeleted, log)
		}
	}

	c, d := sync("/w/src", remote)
	expect("first sync", 30, 0, c, d)
	c, d = sync("/w/src", remote)
	expect("nothing changed", 0, 0, c, d)

	write("a b.txt", []byte("SPACES")) // same size, only newer
	later := time.Now().Add(5 * time.Second)
	if err := os.Chtimes(filepath.Join(src, "a b.txt"), later, later); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(src, "a", "empty")); err != nil {
		t.Fatal(err)
	}
	time.Sleep(2 * time.Second) // Docker shows a changed file time late
	c, d = sync("/w/src", remote)
	expect("one changed, one deleted", 1, 1, c, d)

	c, d = sync(remote, "/w/down")
	expect("download", 29, 0, c, d)
	if want, got := readTree(t, src), readTree(t, down); !maps.EqualFunc(want, got, bytes.Equal) {
		t.Fatalf("download differs: %q and %q", slices.Sorted(maps.Keys(want)), slices.Sorted(maps.Keys(got)))
	}

	// Copy and move inside the bucket, then delete everything.
	other := remote + "-copy/ü 1.bin"
	if client == "aws" {
		run("s3", "cp", remote+"/big.bin", other)
		run("s3", "mv", other, remote+"-copy/2.bin")
		run("s3", "cp", remote+"-copy/2.bin", "/w/down/copy.bin")
		run("s3", "rm", "--recursive", remote+"-copy/")
		run("s3", "rm", "--recursive", remote+"/")
		if out := run("s3api", "list-objects-v2", "--bucket", bucket, "--prefix", "aws"); strings.Contains(out, "Contents") {
			t.Fatal(out)
		}
	} else {
		run("copyto", remote+"/big.bin", other)
		run("moveto", other, remote+"-copy/2.bin")
		run("check", "--download", "--one-way", "/w/src", remote)
		run("copyto", remote+"-copy/2.bin", "/w/down/copy.bin")
		run("purge", remote+"-copy")
		run("delete", remote)
		if out := run("size", remote); !strings.Contains(out, "Total objects: 0") {
			t.Fatal(out)
		}
	}
	files := readTree(t, down)
	if !bytes.Equal(files["copy.bin"], files["big.bin"]) {
		t.Fatal("the copy differs")
	}
}

func readTree(t *testing.T, root string) map[string][]byte {
	t.Helper()
	files := map[string][]byte{}
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		body, err := os.ReadFile(path)
		files[strings.TrimPrefix(path, root+"/")] = body
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return files
}
