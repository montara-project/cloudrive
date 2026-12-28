package connectors

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"

	"golang.org/x/oauth2"
)

type driveTransport map[string]string

func (responses driveTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	body, ok := responses[req.URL.Query().Get("q")]
	if !ok || req.Method != http.MethodGet {
		return nil, errNotFound(req.URL.Query().Get("q"))
	}
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
}

func TestGoogleDriveListObjects(t *testing.T) {
	responses := driveTransport{
		"name = 'A' and 'root' in parents and trashed = false": `{"files":[{"id":"a","mimeType":"application/vnd.google-apps.folder"}]}`,
		"name = 'B' and 'root' in parents and trashed = false": `{"files":[{"id":"b","mimeType":"application/vnd.google-apps.folder"}]}`,
		"name = 'same' and 'a' in parents and trashed = false": `{"files":[{"id":"aa","mimeType":"application/vnd.google-apps.folder"}]}`,
		"name = 'same' and 'b' in parents and trashed = false": `{"files":[{"id":"bb","mimeType":"application/vnd.google-apps.folder"}]}`,
		"'aa' in parents and trashed = false":                  `{"files":[{"id":"1","name":"empty","size":"0"},{"id":"2","name":"child","mimeType":"application/vnd.google-apps.folder"}],"nextPageToken":"more"}`,
		"'bb' in parents and trashed = false":                  `{"files":[{"id":"3","name":"other","size":"42"}]}`,
	}
	ctx := context.WithValue(context.Background(), oauth2.HTTPClient, &http.Client{Transport: responses})
	c := &gdriveConnector{rootFolder: "root", paths: map[string]driveFile{}, tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "test"})}
	a, err := c.ListObjects(ctx, "A/same/", "/", "", 2)
	if err != nil || len(a.CommonPrefixes) != 1 || a.CommonPrefixes[0] != "A/same/child/" || len(a.Objects) != 1 || a.Objects[0].Key != "A/same/empty" || !a.IsTruncated || a.NextContinuationToken != "more" {
		t.Fatalf("A: %+v, %v", a, err)
	}
	b, err := c.ListObjects(ctx, "B/same/", "/", "", 2)
	if err != nil || len(b.Objects) != 1 || b.Objects[0].Key != "B/same/other" || b.Objects[0].Size != 42 {
		t.Fatalf("B: %+v, %v", b, err)
	}
	flat, err := c.ListObjects(ctx, "A/same", "", "", 2)
	if err != nil || len(flat.CommonPrefixes) != 0 || len(flat.Objects) != 2 || flat.Objects[1].Key != "A/same/child" {
		t.Fatalf("no delimiter: %+v, %v", flat, err)
	}
}
