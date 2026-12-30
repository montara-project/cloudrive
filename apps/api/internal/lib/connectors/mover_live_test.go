package connectors

import (
	"bytes"
	"errors"
	"io"
	"os"
	"testing"

	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
)

// Runs the same guarantees against a real S3 server, for example MinIO:
// TEST_MOVER_S3=127.0.0.1:9000 TEST_MOVER_KEY=... TEST_MOVER_SECRET=...
func TestMoverLiveS3(t *testing.T) {
	endpoint := os.Getenv("TEST_MOVER_S3")
	if endpoint == "" {
		t.Skip("TEST_MOVER_S3 is not set")
	}
	bucket := func(versioned bool) *s3Connector {
		name := "mover-" + uuid.NewString()
		c, err := newS3Connector(AccountInput{AllowPrivateEndpoints: true}, Credentials{"access_key_id": os.Getenv("TEST_MOVER_KEY"), "secret_access_key": os.Getenv("TEST_MOVER_SECRET"), "endpoint": endpoint, "bucket": name, "secure": false})
		if err != nil {
			t.Fatal(err)
		}
		if err = c.client.MakeBucket(t.Context(), name, minio.MakeBucketOptions{}); err != nil {
			t.Fatal(err)
		}
		if versioned {
			if err = c.client.EnableVersioning(t.Context(), name); err != nil {
				t.Fatal(err)
			}
		}
		return c
	}
	for _, versioned := range []bool{true, false} {
		src, dst := bucket(true), bucket(versioned)
		for _, size := range []int{0, 5, 17<<20 + 3} {
			data, name := moverBytes(size), "out-"+itoa(int64(size))
			if _, err := src.PutObject(t.Context(), "in", bytes.NewReader(data), int64(size), "text/plain"); err != nil {
				t.Fatal(err)
			}
			r := newMoverRun(t, t.Context(), src, dst, MoverRef{Key: "in"}, MoverRef{}, name)
			r.stop = func(n int) error {
				if n == 2 && size > moverChunk {
					return errMoverStop
				}
				return nil
			}
			if _, err := MoverCopy(t.Context(), r.MoverFile); size > moverChunk && !errors.Is(err, errMoverStop) {
				t.Fatal(err)
			}
			r.stop = nil
			copied, err := MoverCopy(t.Context(), r.MoverFile)
			if err != nil {
				t.Fatal(versioned, size, err)
			}
			body, _, err := dst.GetObject(t.Context(), name)
			if err != nil {
				t.Fatal(err)
			}
			got, err := io.ReadAll(body)
			body.Close()
			if err != nil || !bytes.Equal(got, data) {
				t.Fatal("content", err)
			}
			other := r.MoverFile
			other.Key, other.Checkpoint = "key-2", nil
			if _, err = MoverCopy(t.Context(), other); !errors.Is(err, ErrCollision) {
				t.Fatal("overwrite", err)
			}
			if err = MoverTrash(t.Context(), r.MoverFile, copied); !errors.Is(err, ErrNotSupported) {
				t.Fatal("trash", err)
			}
			if n, err := MoverStat(t.Context(), src, MoverRef{Key: "in"}); err != nil || n.MoveBlocked != "move_unsupported" {
				t.Fatal(n, err)
			}
		}
		page, err := MoverList(t.Context(), dst, MoverRef{}, "")
		if err != nil || len(page.Items) != 3 {
			t.Fatal(page, err)
		}
		folder, err := MoverFolder(t.Context(), dst, MoverRef{}, "folder", "k")
		if err != nil {
			t.Fatal(err)
		}
		if err = MoverTrashFolder(t.Context(), *folderFile(dst, folder)); !errors.Is(err, ErrNotSupported) {
			t.Fatal(err)
		}
	}
	// A racing writer's data must come back when the server keeps versions.
	c := bucket(true)
	for _, who := range []string{"theirs", "ours"} {
		if _, err := c.PutObject(t.Context(), "k", bytes.NewReader([]byte(who)), int64(len(who)), ""); err != nil {
			t.Fatal(err)
		}
	}
	m := moverS3{c}
	_, version, err := m.head(t.Context(), "k")
	if err != nil {
		t.Fatal(err)
	}
	if err = m.settle(t.Context(), "k", version); !errors.Is(err, ErrCollision) {
		t.Fatal(err)
	}
	body, _, err := c.GetObject(t.Context(), "k")
	if err != nil {
		t.Fatal(err)
	}
	defer body.Close()
	if got, _ := io.ReadAll(body); string(got) != "theirs" {
		t.Fatalf("current is %q", got)
	}
}

// The marker steps used for B2, on a real versioned server.
func TestMoverLiveUndo(t *testing.T) {
	endpoint := os.Getenv("TEST_MOVER_S3")
	if endpoint == "" {
		t.Skip("TEST_MOVER_S3 is not set")
	}
	name := "mover-" + uuid.NewString()
	c, err := newS3Connector(AccountInput{AllowPrivateEndpoints: true}, Credentials{"access_key_id": os.Getenv("TEST_MOVER_KEY"), "secret_access_key": os.Getenv("TEST_MOVER_SECRET"), "endpoint": endpoint, "bucket": name, "secure": false})
	if err != nil {
		t.Fatal(err)
	}
	if err = c.client.MakeBucket(t.Context(), name, minio.MakeBucketOptions{}); err != nil {
		t.Fatal(err)
	}
	if err = c.client.EnableVersioning(t.Context(), name); err != nil {
		t.Fatal(err)
	}
	put := func(data string) {
		if _, err := c.PutObject(t.Context(), "in", bytes.NewReader([]byte(data)), int64(len(data)), ""); err != nil {
			t.Fatal(err)
		}
	}
	put("source")
	c.b2Drive = c.core
	r := newMoverRun(t, t.Context(), c, c, MoverRef{Key: "in"}, MoverRef{}, "out")
	copied, err := MoverCopy(t.Context(), r.MoverFile)
	if err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err = MoverTrash(t.Context(), r.MoverFile, copied); err != nil {
			t.Fatal(err)
		}
		if _, err = MoverStat(t.Context(), c, r.Node.Ref); !errors.Is(err, ErrMissing) {
			t.Fatal("source is visible", err)
		}
		if err = MoverRestore(t.Context(), r.MoverFile); err != nil {
			t.Fatal(err)
		}
		if n, err := MoverStat(t.Context(), c, r.Node.Ref); err != nil || n.Version != r.Node.Version {
			t.Fatal(n, err)
		}
	}
	if err = MoverTrash(t.Context(), r.MoverFile, copied); err != nil {
		t.Fatal(err)
	}
	put("newer")
	if err = MoverRestore(t.Context(), r.MoverFile); !errors.Is(err, ErrCollision) {
		t.Fatal(err)
	}
	if n, err := MoverStat(t.Context(), c, r.Node.Ref); err != nil || n.Size != 5 {
		t.Fatal("the newer file was replaced", n, err)
	}
}
