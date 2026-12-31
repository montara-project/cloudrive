package connectors

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

// fakeS3Transport answers ListObjectsV2 from memory, keyed by bucket name,
// so the probe runs without listening on a port.
type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func fakeS3Transport(requests *atomic.Int32) http.RoundTripper {
	return roundTripFunc(func(r *http.Request) (*http.Response, error) {
		requests.Add(1)
		respond := func(status int, body string) (*http.Response, error) {
			return &http.Response{
				StatusCode: status,
				Header: http.Header{
					"X-Amz-Request-Id": {"request"},
					"Content-Type":     {"application/xml"},
				},
				Body:    io.NopCloser(strings.NewReader(body)),
				Request: r,
			}, nil
		}
		bucket := strings.Trim(strings.SplitN(strings.TrimPrefix(r.URL.Path, "/"), "/", 2)[0], "/")
		listing := func(name string, truncated bool) string {
			token := ""
			if truncated {
				token = "<NextContinuationToken>next</NextContinuationToken>"
			}
			return `<?xml version="1.0" encoding="UTF-8"?>` +
				`<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">` +
				`<Name>` + name + `</Name><MaxKeys>1</MaxKeys><IsTruncated>` +
				fmt.Sprint(truncated) + `</IsTruncated>` + token + `</ListBucketResult>`
		}
		switch bucket {
		case "missing-bucket":
			return respond(http.StatusNotFound, `<Error><Code>NoSuchBucket</Code><RequestId>request</RequestId></Error>`)
		case "denied-bucket":
			return respond(http.StatusForbidden, `<Error><Code>AccessDenied</Code><RequestId>request</RequestId></Error>`)
		case "region-bucket":
			return respond(http.StatusBadRequest, `<Error><Code>AuthorizationHeaderMalformed</Code><RequestId>request</RequestId></Error>`)
		case "busy-bucket":
			return respond(http.StatusServiceUnavailable, `<Error><Code>ServiceUnavailable</Code><RequestId>request</RequestId></Error>`)
		case "html-bucket":
			return respond(http.StatusOK, `<!DOCTYPE html><html><head><title>Welcome</title></head><body>Not S3</body></html>`)
		case "truncated-bucket":
			return respond(http.StatusOK, listing(bucket, true))
		case "noname-bucket":
			return respond(http.StatusOK, `<?xml version="1.0"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><MaxKeys>1</MaxKeys><IsTruncated>false</IsTruncated></ListBucketResult>`)
		case "server-bucket":
			return respond(http.StatusOK, `<Server><Name>printer</Name></Server>`)
		case "feed-bucket":
			return respond(http.StatusOK, `<Feed><Contents><Key>x</Key></Contents></Feed>`)
		case "newline-bucket":
			return respond(http.StatusOK, "<?xml version=\"1.0\"?><ListBucketResult\n><MaxKeys>1</MaxKeys><IsTruncated>false</IsTruncated></ListBucketResult>")
		case "down-bucket":
			return nil, fmt.Errorf("dial tcp 127.0.0.1:9000: connect: connection refused")
		default:
			return respond(http.StatusOK, listing(bucket, false))
		}
	})
}

func probeConnector(bucket string, transport http.RoundTripper) *s3Connector {
	return &s3Connector{
		endpoint: "127.0.0.1:9000",
		bucket:   bucket,
		options: minio.Options{
			Creds:     credentials.NewStaticV4("test-key", "test-secret-value", ""),
			Secure:    false,
			Region:    "us-east-1",
			Transport: transport,
		},
	}
}

func TestS3ConnectorTestConnection(t *testing.T) {
	cases := []struct {
		name     string
		bucket   string
		want     error // nil means success
		wantReqs int32
	}{
		{"success", "ok-bucket", nil, 1},
		{"listing without name", "noname-bucket", nil, 1},
		{"listing root followed by newline", "newline-bucket", nil, 1},
		{"other XML with name is not a listing", "server-bucket", ErrS3TestInvalidReply, 1},
		{"other XML with contents is not a listing", "feed-bucket", ErrS3TestInvalidReply, 1},
		{"truncated listing fetches one page", "truncated-bucket", nil, 1},
		{"html page is not a listing", "html-bucket", ErrS3TestInvalidReply, 1},
		{"invalid bucket name", "my bucket", ErrS3TestInvalidBucket, 0},
		{"invalid bucket path", "archive/2024", ErrS3TestInvalidBucket, 0},
		{"access denied", "denied-bucket", ErrS3TestAccessDenied, 1},
		{"wrong region", "region-bucket", ErrS3TestSignature, 1},
		{"missing bucket", "missing-bucket", ErrS3TestBucketNotFound, 1},
		{"unreachable endpoint", "down-bucket", ErrS3TestUnreachable, 1},
		{"service unavailable sends one request", "busy-bucket", ErrS3TestFailed, 1},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var requests atomic.Int32
			conn := probeConnector(tc.bucket, fakeS3Transport(&requests))
			err := conn.testConnection(context.Background())
			if tc.want == nil && err != nil {
				t.Fatalf("testConnection: %v", err)
			}
			if tc.want != nil && !errors.Is(err, tc.want) {
				t.Fatalf("testConnection: got %v, want %v", err, tc.want)
			}
			if got := requests.Load(); got != tc.wantReqs {
				t.Fatalf("requests: got %d, want %d", got, tc.wantReqs)
			}
			if err != nil && strings.Contains(err.Error(), "test-secret-value") {
				t.Fatal("error leaks the secret key")
			}
		})
	}
}

// With a blank region minio first fetches the bucket location; the listing
// that follows (without a Name) must be judged by its own reply, not the
// location reply still held in the probe buffer.
func TestS3ConnectorTestConnectionBlankRegion(t *testing.T) {
	var requests atomic.Int32
	transport := roundTripFunc(func(r *http.Request) (*http.Response, error) {
		requests.Add(1)
		body := `<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><MaxKeys>1</MaxKeys><IsTruncated>false</IsTruncated></ListBucketResult>`
		if _, ok := r.URL.Query()["location"]; ok {
			body = `<?xml version="1.0" encoding="UTF-8"?><LocationConstraint xmlns="http://s3.amazonaws.com/doc/2006-03-01/">us-east-1</LocationConstraint>`
		}
		return &http.Response{
			StatusCode: http.StatusOK,
			Header:     http.Header{"X-Amz-Request-Id": {"request"}, "Content-Type": {"application/xml"}},
			Body:       io.NopCloser(strings.NewReader(body)),
			Request:    r,
		}, nil
	})
	conn := probeConnector("noname-bucket", transport)
	conn.options.Region = ""
	if err := conn.testConnection(context.Background()); err != nil {
		t.Fatalf("blank region listing without name: %v", err)
	}
	if got := requests.Load(); got != 2 {
		t.Fatalf("requests: got %d, want 2 (location + listing)", got)
	}
}

func TestTestS3ConnectionRejectsIncompleteCredentials(t *testing.T) {
	raw, _ := json.Marshal(map[string]string{"endpoint": "127.0.0.1:9000", "bucket": "b"})
	account := AccountInput{Settings: json.RawMessage(`{"secure":false}`)}
	err := TestS3Connection(context.Background(), account, raw)
	if err == nil {
		t.Fatal("want error for missing access keys")
	}
}
