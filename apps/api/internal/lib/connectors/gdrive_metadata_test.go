package connectors

import (
	"context"
	"golang.org/x/oauth2"
	"net/http"
	"testing"
)

func metadataTest(root string, transport driveHTTP) (context.Context, *gdriveConnector) {
	return context.WithValue(context.Background(), oauth2.HTTPClient, &http.Client{Transport: transport}), &gdriveConnector{rootFolder: root, paths: map[string]driveFile{}, tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "test"})}
}

func TestGoogleMetadataSearch(t *testing.T) {
	ctx, c := metadataTest("custom", func(r *http.Request) (*http.Response, error) {
		switch r.URL.Path {
		case "/drive/v3/files/folder":
			return driveReply(200, `{"id":"folder","name":"A","mimeType":"application/vnd.google-apps.folder","parents":["custom"]}`)
		case "/drive/v3/files/other":
			return driveReply(200, `{"id":"other","name":"B","mimeType":"application/vnd.google-apps.folder"}`)
		case "/drive/v3/files/lost":
			return driveReply(403, "")
		}
		q := r.URL.Query()
		if q.Get("q") != `name contains 'O\'Brien\\' and trashed = false` {
			t.Errorf("unexpected query %v", q)
		}
		if q.Get("pageToken") == "" {
			return driveReply(200, `{"files":[{"id":"outside","parents":["other"],"name":"X"}],"nextPageToken":"a+/="}`)
		}
		if q.Get("pageToken") != "a+/=" {
			t.Fatal(q)
		}
		return driveReply(200, `{"files":[{"id":"1","parents":["folder"],"name":"same"},{"id":"2","parents":["folder"],"name":"same"},{"id":"3","name":"X","parents":["lost"]},{"id":"4","parents":["custom"],"name":"deleted","trashed":true}]}`)
	})
	first, err := c.Metadata(ctx, "search", `O'Brien\`, "")
	if err != nil || len(first.Items) != 0 || first.Next != "a+/=" {
		t.Fatal(first, err)
	}
	page, err := c.Metadata(ctx, "search", `O'Brien\`, first.Next)
	if err != nil || !page.Partial || len(page.Items) != 2 || page.Items[0].Key != "A/same" || page.Items[0].ID == page.Items[1].ID || len(c.paths) != 0 {
		t.Fatal(page, err)
	}
}
