package connectors

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"golang.org/x/oauth2"
)

func TestCategoryCloudPages(t *testing.T) {
	transport := driveHTTP(func(r *http.Request) (*http.Response, error) {
		switch r.URL.Path {
		case "/v1.0/drives/d/items/rootID:/docs:/children":
			if r.Method != "GET" {
				t.Error(r.Method)
			}
			if r.URL.Query().Get("skip") == "2" {
				return driveReply(200, `{"value":[{"id":"id","file":{"mimeType":"image/jpeg"},"name":"pic"}]}`)
			}
			return driveReply(200, `{"value":[{"name":"child","folder":{}},{"name":"link","remoteItem":{},"folder":{}}],"@odata.nextLink":"https://graph.microsoft.com/next?skip=2"}`)
		case "/2/files/list_folder":
			body, _ := io.ReadAll(r.Body)
			if !strings.Contains(string(body), `"path":"/root/docs"`) {
				t.Error(string(body))
			}
			return driveReply(200, `{"entries":[{".tag":"folder","name":"child"}],"cursor":"more","has_more":true}`)
		case "/2/files/list_folder/continue":
			body, _ := io.ReadAll(r.Body)
			if string(body) != `{"cursor":"more"}` {
				t.Error(string(body))
			}
			return driveReply(200, `{"entries":[{".tag":"file","id":"id","name":"pic"}]}`)
		}
		return nil, fmt.Errorf("unexpected request %s", r.URL)
	})
	ctx := context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: transport})
	src := oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "synthetic"})
	for _, conn := range []Connector{&onedriveConnector{driveID: "d", rootItem: "rootID", tokenSrc: src}, &dropboxConnector{rootPath: "/root/", tokenSrc: src}} {
		listed, err := conn.ListObjects(ctx, "docs/", "/", "", 100)
		if err != nil || !listed.IsTruncated || len(listed.CommonPrefixes) != 1 || listed.CommonPrefixes[0] != "docs/child/" {
			t.Error("folder browser", listed, err)
		}
		page, err := CategoryObjects(ctx, conn, "docs/", "", 100)
		if err != nil || !page.IsTruncated || len(page.CommonPrefixes) != 1 || page.CommonPrefixes[0] != "docs/child/" {
			t.Fatal(page, err)
		}
		page, err = CategoryObjects(ctx, conn, "docs/", page.NextContinuationToken, 100)
		if err != nil || page.IsTruncated || len(page.Objects) != 1 || page.Objects[0].Key != "docs/pic" || page.Objects[0].ID != "id" {
			t.Fatal(page, err)
		}
	}
}

func TestCategoryS3(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if r.Method != "GET" || q.Get("prefix") != "allowed/" || q.Get("list-type") != "2" || q.Get("delimiter") != "" {
			t.Error(r.URL)
		}
		key := "allowed/nested/image.jpg"
		if q.Get("continuation-token") == "next" {
			key = "private/file"
		}
		fmt.Fprintf(w, `<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>next</NextContinuationToken><Contents><Key>%s</Key></Contents></ListBucketResult>`, key)
	}))
	defer srv.Close()
	c, err := newS3Connector(AccountInput{Settings: []byte(`{"root_prefix":"allowed/"}`), AllowPrivateEndpoints: true}, Credentials{"endpoint": strings.TrimPrefix(srv.URL, "http://"), "access_key_id": "test", "secret_access_key": "test", "bucket": "bucket", "secure": false, "region": "us-east-1"})
	if err != nil {
		t.Fatal(err)
	}
	page, err := CategoryObjects(t.Context(), c, "", "", 100)
	if err != nil || len(page.Objects) != 1 || page.Objects[0].Key != "nested/image.jpg" || page.NextContinuationToken != "next" {
		t.Fatal(page, err)
	}
	if _, err = CategoryObjects(t.Context(), c, "", page.NextContinuationToken, 100); err != ErrDenied {
		t.Fatal(err)
	}
}

func TestCategoryS3Cancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	stopped := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cancel()
		select {
		case <-r.Context().Done():
			close(stopped)
		case <-time.After(2 * time.Second):
			t.Error("S3 request still active")
		}
	}))
	defer srv.Close()
	c, err := newS3Connector(AccountInput{AllowPrivateEndpoints: true}, Credentials{"endpoint": strings.TrimPrefix(srv.URL, "http://"), "access_key_id": "test", "secret_access_key": "test", "bucket": "bucket", "secure": false, "region": "us-east-1"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = CategoryObjects(ctx, c, "", "", 100); err == nil {
		t.Fatal("expected cancellation")
	}
	select {
	case <-stopped:
	case <-time.After(3 * time.Second):
		t.Fatal("cancellation not propagated")
	}
}
