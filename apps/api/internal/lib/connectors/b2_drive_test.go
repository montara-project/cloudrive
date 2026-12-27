package connectors

import (
	"bytes"
	"context"
	"crypto/md5"
	"crypto/sha256"
	"crypto/tls"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

func b2TestClient(t *testing.T, endpoint string, secure bool) *s3Connector {
	t.Helper()
	c, err := newS3Connector(AccountInput{}, Credentials{"access_key_id": "testaccess", "secret_access_key": "testpassword", "endpoint": endpoint, "bucket": "bucket", "region": "us-west-004", "secure": secure, "tls_skip_verify": secure})
	if err != nil {
		t.Fatal(err)
	}
	core, err := newB2DriveCore(endpoint, minio.Options{
		Creds:  credentials.NewStaticV4("testaccess", "testpassword", ""),
		Secure: secure, Region: "us-west-004",
		Transport: &http.Transport{TLSClientConfig: &tls.Config{InsecureSkipVerify: true}},
	})
	if err != nil {
		t.Fatal(err)
	}
	c.b2Drive = core
	return c
}

func TestB2Detection(t *testing.T) {
	for endpoint, want := range map[string]bool{"s3.us-west-004.backblazeb2.com": true, "s3.us-west-004.backblazeb2.com:443": true, "s3.us-west-004.backblazeb2.com.invalid": false, "s3.amazonaws.com": false, "s3.us-west-004.notbackblazeb2.com": false} {
		c, err := newS3Connector(AccountInput{}, Credentials{"access_key_id": "test", "secret_access_key": "test", "endpoint": endpoint, "bucket": "bucket"})
		if err != nil || (c.b2Drive != nil) != want {
			t.Fatal(endpoint, err)
		}
	}
}

func b2Op(key string, b []byte) DriveOperation {
	return DriveOperation{Action: "upload", Key: key, Size: int64(len(b)), Body: bytes.NewReader(b), ContentType: "image/jpeg"}
}

func TestB2Wire(t *testing.T) {
	for _, scenario := range []string{"ok", "empty", "multiple", "race", "forbidden", "ambiguous", "lateDenied", "cancel", "lost", "disconnect", "badDigest", "short", "alias"} {
		t.Run(scenario, func(t *testing.T) {
			data := bytes.Repeat([]byte{0xab}, 3379)
			if scenario == "empty" {
				data = nil
			}
			if scenario == "multiple" {
				data = bytes.Repeat([]byte{0xf1}, (8<<20)+1)
			}
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			var uploaded bytes.Buffer
			var heads, starts, parts, aborts, completes int
			var mu sync.Mutex
			started, release := make(chan struct{}), make(chan struct{})
			server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				mu.Lock()
				defer mu.Unlock()
				if !strings.Contains(r.Header.Get("Authorization"), "/us-west-004/s3/aws4_request") || r.URL.Path != "/bucket/photo.jpg" {
					t.Error("bad signing or path")
				}
				q := r.URL.Query()
				if scenario != "ambiguous" {
					w.Header().Set("X-Amz-Request-Id", "req")
				}
				switch {
				case r.Method == "HEAD":
					heads++
					if scenario == "cancel" && heads == 2 {
						cancel()
						<-r.Context().Done()
						return
					}
					if scenario == "forbidden" || scenario == "lateDenied" && heads == 2 {
						w.WriteHeader(403)
						return
					}
					if scenario == "race" && heads == 2 || scenario == "disconnect" && heads == 3 {
						w.Header().Set("Last-Modified", "Wed, 21 Oct 2015 07:28:00 GMT")
						w.Header().Set("ETag", `"other"`)
						return
					}
					w.WriteHeader(404)
				case r.Method == "POST" && q.Has("uploads"):
					starts++
					if scenario == "alias" {
						close(started)
						<-release
					}
					fmt.Fprint(w, `<InitiateMultipartUploadResult><Bucket>bucket</Bucket><Key>photo.jpg</Key><UploadId>abc</UploadId></InitiateMultipartUploadResult>`)
				case r.Method == "PUT" && q.Get("uploadId") == "abc":
					parts++
					b, err := io.ReadAll(r.Body)
					md, sha := md5.Sum(b), sha256.Sum256(b)
					if err != nil || r.ContentLength != int64(len(b)) || r.Header.Get("Content-MD5") != base64.StdEncoding.EncodeToString(md[:]) || r.Header.Get("X-Amz-Content-Sha256") != hex.EncodeToString(sha[:]) || len(r.TransferEncoding) != 0 || r.Header.Get("X-Amz-Trailer") != "" || r.Header.Get("X-Amz-Checksum-Algorithm") != "" || q.Get("partNumber") != fmt.Sprint(parts) {
						t.Error("invalid part framing or checksum")
					}
					uploaded.Write(b)
					if scenario == "badDigest" {
						w.WriteHeader(400)
						fmt.Fprint(w, "<Error><Code>BadDigest</Code><Message>private</Message></Error>")
						return
					}
					w.Header().Set("ETag", fmt.Sprintf(`"%x"`, md))
				case r.Method == "POST" && q.Get("uploadId") == "abc":
					completes++
					if heads != 2 {
						t.Error("missing final HEAD")
					}
					if scenario == "disconnect" {
						conn, _, err := w.(http.Hijacker).Hijack()
						if err != nil {
							t.Error(err)
							return
						}
						conn.Close()
						return
					}
					if scenario == "lost" {
						w.WriteHeader(503)
						fmt.Fprint(w, "<Error><Code>SlowDown</Code></Error>")
						return
					}
					fmt.Fprint(w, `<CompleteMultipartUploadResult><Bucket>bucket</Bucket><Key>photo.jpg</Key><ETag>"tag"</ETag></CompleteMultipartUploadResult>`)
				case r.Method == "DELETE" && q.Get("uploadId") == "abc":
					aborts++
					w.WriteHeader(204)
				default:
					t.Error("unexpected request", r.Method)
					w.WriteHeader(501)
				}
			}))
			defer server.Close()
			addr := strings.TrimPrefix(server.URL, "https://")
			c := b2TestClient(t, addr, true)
			op := b2Op("photo.jpg", data)
			if scenario == "short" {
				op.Size++
			}
			var err error
			if scenario == "alias" {
				done := make(chan error, 1)
				go func() { _, _, e := c.Drive(t.Context(), op); done <- e }()
				select {
				case <-started:
				case e := <-done:
					t.Fatal(e)
				}
				other := b2TestClient(t, addr, true)
				other.rootPrefix = "photo"
				_, _, e := other.Drive(t.Context(), b2Op(".jpg", data))
				close(release)
				if !errors.Is(e, errUploadName) {
					t.Error(e)
				}
				err = <-done
			} else {
				_, _, err = c.Drive(ctx, op)
			}
			if scenario == "disconnect" {
				if !errors.Is(err, ErrB2Unconfirmed) {
					t.Fatal(err)
				}
				_, _, retryErr := c.Drive(t.Context(), b2Op("photo.jpg", []byte("replay")))
				if !errors.Is(retryErr, ErrCollision) {
					t.Fatal(retryErr)
				}
			}
			mu.Lock()
			defer mu.Unlock()
			switch scenario {
			case "ok", "empty", "multiple", "alias":
				if err != nil || !bytes.Equal(uploaded.Bytes(), data) || parts < 1 || starts != 1 || completes != 1 || aborts != 0 {
					t.Fatal(err, starts, parts, completes, aborts)
				}
			case "disconnect":
				if starts != 1 || completes != 1 || aborts != 1 || !bytes.Equal(uploaded.Bytes(), data) {
					t.Fatal(starts, completes, aborts)
				}
			case "forbidden", "ambiguous":
				if err == nil || starts != 0 {
					t.Fatal(err, starts)
				}
			default:
				if err == nil || aborts != 1 || strings.Contains(err.Error(), "private") || (scenario == "lost" && completes != 1) || (scenario != "lost" && completes != 0) {
					t.Fatal(err, aborts, completes)
				}
				if scenario == "race" && (!errors.Is(err, ErrCollision) || errors.Is(err, errUploadName)) {
					t.Fatal(err)
				}
			}
		})
	}
}

func TestB2LocalMinio(t *testing.T) {
	endpoint := os.Getenv("CLOUDRIVE_TEST_MINIO")
	if !strings.HasPrefix(endpoint, "127.0.0.1:") {
		t.Skip("requires disposable local MinIO")
	}
	c := b2TestClient(t, endpoint, false)
	ctx := t.Context()
	if err := c.client.MakeBucket(ctx, c.bucket, minio.MakeBucketOptions{Region: "us-west-004"}); err != nil {
		t.Fatal(err)
	}
	defer c.client.RemoveBucket(ctx, c.bucket)
	for _, size := range []int{0, 3379, 9 << 20} {
		data := bytes.Repeat([]byte("x"), size)
		key := fmt.Sprintf("%d.jpg", size)
		if _, _, err := c.Drive(ctx, b2Op(key, data)); err != nil {
			t.Fatal(err)
		}
		defer c.DeleteObject(ctx, key)
		if _, _, err := c.Drive(ctx, b2Op(key, []byte("other"))); !errors.Is(err, ErrCollision) {
			t.Fatal(err)
		}
		for i := 1; i <= 2; i++ {
			saved, err := UploadCopy(ctx, c, b2Op(key, data))
			if err != nil || saved != fmt.Sprintf("%d (%d).jpg", size, i) {
				t.Fatal(saved, err)
			}
			defer c.DeleteObject(ctx, saved)
		}
		body, _, err := c.GetObject(ctx, key)
		if err != nil {
			t.Fatal(err)
		}
		got, err := io.ReadAll(body)
		body.Close()
		if err != nil || !bytes.Equal(got, data) {
			t.Fatal("content mismatch", err)
		}
	}
}

func TestS3ConditionalPutTLS(t *testing.T) {
	var puts int
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		puts++
		data, err := io.ReadAll(r.Body)
		if err != nil || r.Method != "PUT" || r.Header.Get("If-None-Match") != "*" || r.Header.Get("X-Amz-Content-Sha256") != "UNSIGNED-PAYLOAD" || r.Header.Get("X-Amz-Trailer") != "" || !strings.Contains(r.Header.Get("Authorization"), "if-none-match") || len(data) != 3379 {
			t.Error("unexpected conditional PUT")
		}
		w.WriteHeader(501)
		fmt.Fprint(w, "<Error><Code>NotImplemented</Code></Error>")
	}))
	defer server.Close()
	c := b2TestClient(t, strings.TrimPrefix(server.URL, "https://"), true)
	c.b2Drive = nil
	_, _, err := c.Drive(t.Context(), b2Op("photo.jpg", make([]byte, 3379)))
	if minio.ToErrorResponse(err).StatusCode != 501 || puts != 1 {
		t.Fatal(err, puts)
	}
}

func TestB2LogRedaction(t *testing.T) {
	var logs bytes.Buffer
	old := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, nil)))
	defer slog.SetDefault(old)
	for _, code := range []string{"BadDigest", "privateCode"} {
		err := b2Failure("part", minio.ErrorResponse{Code: code, StatusCode: 400, Message: "privateContent", Key: "privateKey", BucketName: "privateBucket", RequestID: "privateID"})
		if strings.Contains(err.Error(), "private") {
			t.Fatal("provider details exposed")
		}
	}
	output := logs.String()
	if strings.Contains(output, "private") || !strings.Contains(output, "code=BadDigest status=400") || !strings.Contains(output, "code=Unknown status=400") {
		t.Fatal("unexpected provider logging")
	}
}
