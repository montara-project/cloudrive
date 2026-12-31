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

func TestGoogleDriveListingDoesNotResolveUnverifiedNames(t *testing.T) {
	responses := driveTransport{
		"'top' in parents and trashed = false": `{"files":[{"id":"1","name":"Team","mimeType":"application/vnd.google-apps.folder"},{"id":"2","name":"Team","mimeType":"application/vnd.google-apps.folder"},{"id":"3","name":"A/B","mimeType":"application/vnd.google-apps.folder"}]}`,
		driveNameQuery("Team", "top"):          `{"files":[{"id":"1"},{"id":"2"}]}`,
		driveNameQuery("A", "top"):             `{"files":[]}`,
	}
	ctx := context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: responses})
	c := &gdriveConnector{rootFolder: "top", paths: map[string]driveFile{}, tokenSrc: freshToken{}}
	if _, err := c.ListObjects(ctx, "", "/", "", 200); err != nil {
		t.Fatal(err)
	}
	if err := CheckGoogleFolder(ctx, c, "Team/child"); err != ErrAmbiguousPath {
		t.Error("accepted ambiguous ancestor", err)
	}
	if err := CheckGoogleFolder(ctx, c, "A/B"); err != nil {
		t.Error("new nested prefix", err)
	}
	client, _ := c.client(ctx)
	if _, ok, err := c.resolve(ctx, client, "Team"); ok || err != ErrAmbiguousPath {
		t.Error("duplicate name resolved", ok, err)
	}
	if _, ok, err := c.resolve(ctx, client, "A/B"); ok || err != nil {
		t.Error("literal slash resolved as nested path", ok, err)
	}
}

func TestCheckedGoogleFolderReplacesOldGatewayPath(t *testing.T) {
	responses := driveTransport{
		driveNameQuery("Team", "top"):   `{"files":[{"id":"old","mimeType":"application/vnd.google-apps.folder"}]}`,
		driveNameQuery("report", "old"): `{"files":[{"id":"old-report"}]}`,
		driveNameQuery("report", "new"): `{"files":[{"id":"new-report"}]}`,
	}
	ctx := context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: responses})
	c := &gdriveConnector{rootFolder: "top", paths: map[string]driveFile{}, tokenSrc: freshToken{}}
	gateway := gatewayTree{Connector: c}
	if obj, err := gateway.StatObject(ctx, "Team/report"); err != nil || obj.ID != "old-report" {
		t.Fatal(obj, err)
	}
	responses[driveNameQuery("Team", "top")] = `{"files":[{"id":"new","mimeType":"application/vnd.google-apps.folder"}]}`
	if err := CheckGoogleFolder(ctx, c, "Team"); err != nil {
		t.Fatal(err)
	}
	if obj, err := gateway.StatObject(ctx, "Team/report"); err != nil || obj.ID != "new-report" {
		t.Fatal("wrong object after bucket validation", obj.ID, err)
	}
}
