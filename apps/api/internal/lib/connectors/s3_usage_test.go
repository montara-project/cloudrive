package connectors

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestS3Usage(t *testing.T) {
	var pages atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		pages.Add(1)
		q := r.URL.Query()
		if r.Method != "GET" || q.Get("list-type") != "2" || q.Get("prefix") != "docs/" {
			t.Error("wrong list")
		}
		more := q.Get("continuation-token") == ""
		fmt.Fprintf(w, `<ListBucketResult><IsTruncated>%t</IsTruncated><NextContinuationToken>next</NextContinuationToken><Contents><Key>docs/a</Key><Size>12</Size></Contents></ListBucketResult>`, more)
	}))
	defer srv.Close()
	c, err := newS3Connector(AccountInput{Settings: []byte(`{"root_prefix":"docs/"}`), AllowPrivateEndpoints: true}, Credentials{"endpoint": strings.TrimPrefix(srv.URL, "http://"), "access_key_id": "test", "secret_access_key": "test", "bucket": "bucket", "secure": false, "region": "us-east-1"})
	if err != nil {
		t.Fatal(err)
	}
	var cache S3UsageCache
	if !cache.Get("id", c).Pending {
		t.Fatal("not async")
	}
	deadline := time.Now().Add(3 * time.Second)
	for cache.Get("id", c).Pending && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	if result := cache.Get("id", c); result.Used != 24 || result.Partial || pages.Load() != 2 {
		t.Fatal(result, pages.Load())
	}
	if result := c.scanUsage(t.Context(), 1); result.Used != 12 || !result.Partial || pages.Load() != 3 {
		t.Fatal(result, pages.Load())
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if !c.scanUsage(ctx, 10).Unavailable {
		t.Fatal("cancelled scan")
	}
}
