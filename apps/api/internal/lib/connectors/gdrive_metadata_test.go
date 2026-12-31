package connectors

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"

	"golang.org/x/oauth2"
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

func TestGoogleStar(t *testing.T) {
	writes := 0
	ctx, c := metadataTest("restricted", func(r *http.Request) (*http.Response, error) {
		if r.Method == "GET" {
			switch r.URL.Path {
			case "/drive/v3/files/restricted":
				return driveReply(200, `{"id":"restricted","trashed":false,"mimeType":"application/vnd.google-apps.folder","capabilities":{"canListChildren":true}}`)
			case "/drive/v3/files/new":
				return driveReply(200, `{"id":"new","name":"item","mimeType":"text/plain","parents":["restricted"],"trashed":false}`)
			default:
				return driveReply(404, "")
			}
		}
		body, _ := io.ReadAll(r.Body)
		if r.Method != "PATCH" || r.URL.Path != "/drive/v3/files/new" || string(body) != `{"starred":false}` {
			t.Fatal(r.Method, r.URL, string(body))
		}
		writes++
		return driveReply(200, `{"id":"new"}`)
	})
	c.paths["item"] = driveFile{ID: "old"}
	if err := c.SetStar(ctx, "item", "old", true); err != ErrMissing {
		t.Fatal(err)
	}
	if err := c.SetStar(ctx, "item", "new", false); err != nil || writes != 1 {
		t.Fatal(err, writes)
	}
}

func TestGoogleSharedPagination(t *testing.T) {
	calls := 0
	ctx, c := metadataTest("custom", func(r *http.Request) (*http.Response, error) {
		calls++
		q := r.URL.Query()
		if r.URL.Path != "/drive/v3/files" || q.Get("q") != "sharedWithMe and trashed = false" || q.Get("pageSize") != "100" {
			t.Fatal(r.URL)
		}
		if calls == 1 {
			files := make([]string, 100)
			for i := range files {
				files[i] = fmt.Sprintf(`{"id":"%d","name":"same"}`, i)
			}
			return driveReply(200, `{"files":[`+strings.Join(files, ",")+`],"nextPageToken":"next+/="}`)
		}
		if q.Get("pageToken") != "next+/=" {
			t.Fatal(r.URL)
		}
		return driveReply(200, `{"files":[{"id":"100","name":"same","owners":[{"displayName":"Alice"}]}]}`)
	})
	if _, err := c.Metadata(ctx, "shared", "", ""); err != ErrNotSupported || calls != 0 {
		t.Fatal(err, calls)
	}
	c.rootFolder = "root"
	first, err := c.Metadata(ctx, "shared", "", "")
	if err != nil || len(first.Items) != 100 || first.Items[0].Owner != "" {
		t.Fatal(first, err)
	}
	last, err := c.Metadata(ctx, "shared", "", first.Next)
	if err != nil || len(last.Items) != 1 || last.Items[0].Owner != "Alice" || last.Items[0].ID != "100" || last.Next != "" || calls != 2 {
		t.Fatal(last, err)
	}
}

func TestGoogleMetadataViews(t *testing.T) {
	for view, want := range map[string]string{"recent": "mimeType != 'application/vnd.google-apps.folder'", "starred": "starred = true", "starred-folders": "starred = true and mimeType = 'application/vnd.google-apps.folder'", "search-folders": "name contains 'a' and (mimeType = 'application/vnd.google-apps.folder' or mimeType = 'application/vnd.google-apps.shortcut')"} {
		t.Run(view, func(t *testing.T) {
			ctx, c := metadataTest("root", func(r *http.Request) (*http.Response, error) {
				if r.URL.Path == "/drive/v3/files/root" {
					return driveReply(200, `{"id":"actual"}`)
				}
				if r.URL.Query().Get("q") != want+" and trashed = false" || r.URL.Query().Get("orderBy") != "modifiedTime desc" {
					t.Fatal(r.URL)
				}
				return driveReply(200, `{"files":[{"id":"1","name":"one","starred":true,"ownedByMe":true,"parents":["actual"]}]}`)
			})
			page, err := c.Metadata(ctx, view, "a", "")
			if err != nil || len(page.Items) != 1 || page.Items[0].Unlinked || !page.Items[0].Starred || !page.Items[0].OwnedByMe {
				t.Fatal(page, err)
			}
		})
	}
}

func TestGoogleSharedAccessRevoked(t *testing.T) {
	ctx, c := metadataTest("root", func(r *http.Request) (*http.Response, error) { return driveReply(403, "") })
	if _, err := c.Metadata(ctx, "shared", "", "next"); err != ErrDenied {
		t.Fatal(err)
	}
}

func TestPartialTimeout(t *testing.T) {
	var cancel context.CancelFunc
	ctx, c := metadataTest("custom", func(r *http.Request) (*http.Response, error) {
		if strings.HasSuffix(r.URL.Path, "/slow") {
			cancel()
			return nil, context.DeadlineExceeded
		}
		return driveReply(200, `{"files":[{"id":"ok","parents":["custom"],"name":"done"},{"id":"lost","parents":["slow"],"name":"pending"}]}`)
	})
	ctx, cancel = context.WithCancel(ctx)
	defer cancel()
	page, err := c.Metadata(ctx, "search", "test", "")
	if err != nil || !page.Partial || len(page.Items) != 1 || page.Items[0].ID != "ok" {
		t.Fatal(page, err)
	}
}
func TestQuotaResponse(t *testing.T) {
	for _, reason := range []string{"userRateLimitExceeded", "storageQuotaExceeded", "rateLimitExceeded", "insufficientPermissions"} {
		for _, code := range []int{403, 429} {
			res, _ := driveReply(code, `{"error":{"errors":[{"reason":"`+reason+`"}]}}`)
			err := (&gdriveConnector{}).driveError(res, "metadata")
			if (err == ErrGoogleQuota) != (code == 429 || reason != "insufficientPermissions") {
				t.Fatal(reason, err)
			}
		}
	}
}

func TestGoogleTrashContainment(t *testing.T) {
	ctx, c := metadataTest("root", func(r *http.Request) (*http.Response, error) {
		switch r.URL.Path {
		case "/drive/v3/files/root":
			return driveReply(200, `{"id":"actual"}`)
		case "/drive/v3/files/other":
			return driveReply(200, `{"id":"other","name":"External","mimeType":"application/vnd.google-apps.folder"}`)
		}
		if q := r.URL.Query().Get("q"); q != "trashed = true" {
			t.Errorf("trash query %q", q)
		}
		return driveReply(200, `{"files":[{"id":"inside","name":"x","trashed":true,"parents":["actual"]},{"id":"outside","name":"y","trashed":true,"parents":["other"]},{"id":"live","name":"z","parents":["actual"]}]}`)
	})
	page, err := c.Metadata(ctx, "trash", "", "")
	if err != nil || len(page.Items) != 1 || page.Items[0].ID != "inside" || page.Items[0].Unlinked {
		t.Fatal(page, err)
	}
}

func TestGoogleTrashDescendants(t *testing.T) {
	for _, status := range []int{200, 404, 403, 500} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			ctx, c := metadataTest("custom", func(r *http.Request) (*http.Response, error) {
				if r.URL.Path == "/drive/v3/files/folder" {
					if status != 200 {
						return driveReply(status, `{"error":{"message":"failed"}}`)
					}
					return driveReply(200, `{"id":"folder","name":"docs","mimeType":"application/vnd.google-apps.folder","trashed":true,"parents":["custom"]}`)
				}
				return driveReply(200, `{"files":[{"id":"folder","name":"docs","mimeType":"application/vnd.google-apps.folder","trashed":true,"parents":["custom"]},{"id":"child","name":"item","parents":["folder"],"trashed":true}]}`)
			})
			page, err := c.Metadata(ctx, "trash", "", "")
			if err != nil || len(page.Items) != 1 || page.Items[0].ID != "folder" || page.Partial != (status != 200) {
				t.Fatal(page, err)
			}
		})
	}
}

func TestGoogleRecentAncestors(t *testing.T) {
	ctx, c := metadataTest("root", func(r *http.Request) (*http.Response, error) {
		switch r.URL.Path {
		case "/drive/v3/files/root":
			return driveReply(200, `{"id":"actual"}`)
		case "/drive/v3/files/sub":
			return driveReply(200, `{"id":"sub","name":"Sub","mimeType":"application/vnd.google-apps.folder","parents":["pool"]}`)
		case "/drive/v3/files/pool": // a shared folder hides its own parent
			return driveReply(200, `{"id":"pool","name":"Pool","mimeType":"application/vnd.google-apps.folder"}`)
		}
		if !strings.Contains(r.URL.Query().Get("fields"), "ownedByMe") {
			t.Error("ownedByMe not requested")
		}
		return driveReply(200, `{"files":[{"id":"1","name":"one","parents":["sub"]}]}`)
	})
	page, err := c.Metadata(ctx, "recent", "", "")
	if err != nil || len(page.Items) != 1 || !page.Items[0].Unlinked || strings.Join(page.Items[0].Ancestors, ">") != "sub>pool" {
		t.Fatal(page, err)
	}
}
