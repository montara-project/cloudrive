package connectors

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"testing"

	"golang.org/x/oauth2"
)

func TestCategoryGoogleChanges(t *testing.T) {
	const root = `{"id":"configured","mimeType":"application/vnd.google-apps.folder"}`
	var started bool
	transport := driveHTTP(func(r *http.Request) (*http.Response, error) {
		if r.Method != "GET" {
			t.Error("unexpected mutation")
		}
		q := r.URL.Query()
		switch r.URL.Path {
		case "/drive/v3/files/configured":
			return driveReply(200, root)
		case "/drive/v3/changes/startPageToken":
			started = true
			return driveReply(200, `{"startPageToken":"first"}`)
		case "/drive/v3/files":
			if !started {
				t.Error("lost changes window")
			}
			return driveReply(200, `{"files":[{"id":"file","name":"old.jpg","parents":["dir"],"mimeType":"image/jpeg"},{"id":"shortcut","name":"x","parents":["configured"],"mimeType":"application/vnd.google-apps.shortcut"}]}`)
		case "/drive/v3/files/dir":
			return driveReply(200, `{"id":"dir","name":"Old","mimeType":"application/vnd.google-apps.folder","parents":["configured"]}`)
		case "/drive/v3/files/outside":
			return driveReply(200, `{"id":"outside","name":"Other","mimeType":"application/vnd.google-apps.folder"}`)
		case "/drive/v3/changes":
			switch q.Get("pageToken") {
			case "first":
				return driveReply(200, `{"nextPageToken":"second","changes":[
 {"fileId":"file","file":{"id":"file","name":"new.jpg","parents":["configured"],"mimeType":"image/jpeg"}},
 {"fileId":"lost","removed":true},
 {"fileId":"moved","file":{"id":"moved","name":"private","parents":["outside"],"mimeType":"image/jpeg"}},
 {"fileId":"dir","file":{"id":"dir","name":"New","parents":["configured"],"mimeType":"application/vnd.google-apps.folder"}}
 ]}`)
			case "second":
				return driveReply(200, `{"newStartPageToken":"third","changes":[{"fileId":"dir","file":{"id":"dir","name":"New","parents":["outside"],"mimeType":"application/vnd.google-apps.folder"}}]}`)
			case "expired":
				return driveReply(410, `{}`)
			case "quota":
				return driveReply(403, `{"error":{"errors":[{"reason":"rateLimitExceeded"}]}}`)
			}
		}
		t.Fatalf("unexpected path %s", r.URL.Path)
		return nil, nil
	})
	ctx := context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: transport})
	c := &gdriveConnector{rootFolder: "configured", tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "fake"})}
	first, err := c.CategoryGoogle(ctx, "", "", false)
	if err != nil || first.Watermark != "first" || len(first.Items) != 1 || first.Items[0].Prefix != "Old/" || !slices.Contains(first.Ancestors, "dir") {
		t.Fatal(first, err)
	}
	changes, err := c.CategoryGoogle(ctx, "", first.Watermark, true)
	if err != nil || changes.Watermark != "second" || len(changes.Items) != 1 || changes.Items[0].Name != "new.jpg" || changes.Items[0].Prefix != "" || !slices.Contains(changes.Removed, "lost") || !slices.Contains(changes.Removed, "moved") || !slices.Contains(changes.ChangedFolders, "dir") {
		t.Fatal(changes, err)
	}
	last, err := c.CategoryGoogle(ctx, "", changes.Watermark, true)
	if err != nil || last.Next != "" || last.Watermark != "third" || !slices.Contains(last.Removed, "dir") {
		t.Fatal(last, err)
	}
	for token, want := range map[string]error{"expired": ErrCategoryCursor, "quota": ErrGoogleQuota} {
		if _, err := c.CategoryGoogle(ctx, "", token, true); !errors.Is(err, want) {
			t.Fatal(token, err)
		}
	}
}

func TestCategoryGoogleRootAndAncestry(t *testing.T) {
	for _, test := range []string{"missing", "trashed", "denied", "incomplete", "parent timeout", "cancel"} {
		t.Run(test, func(t *testing.T) {
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			transport := driveHTTP(func(r *http.Request) (*http.Response, error) {
				switch r.URL.Path {
				case "/drive/v3/files/root":
					switch test {
					case "missing":
						return driveReply(404, `{}`)
					case "trashed":
						return driveReply(200, `{"id":"actual","mimeType":"application/vnd.google-apps.folder","trashed":true}`)
					case "denied":
						return driveReply(200, `{"id":"actual","mimeType":"application/vnd.google-apps.folder","capabilities":{"canListChildren":false}}`)
					case "cancel":
						cancel()
					}
					return driveReply(200, `{"id":"actual","mimeType":"application/vnd.google-apps.folder"}`)
				case "/drive/v3/files":
					if test == "incomplete" {
						return driveReply(200, `{"incompleteSearch":true}`)
					}
					return driveReply(200, `{"files":[{"id":"file","name":"x","mimeType":"text/plain","parents":["parent"]}]}`)
				case "/drive/v3/files/parent":
					return nil, context.DeadlineExceeded
				}
				t.Fatal("unexpected request")
				return nil, nil
			})
			ctx = context.WithValue(ctx, oauth2.HTTPClient, &http.Client{Transport: transport})
			c := &gdriveConnector{rootFolder: "root", tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "fake"})}
			page, err := c.CategoryGoogle(ctx, "page", "first", false)
			switch test {
			case "cancel":
				if !errors.Is(err, context.Canceled) {
					t.Fatal(err)
				}
			case "incomplete":
				if !page.Partial || err != nil {
					t.Fatal(page, err)
				}
			case "parent timeout":
				if !errors.Is(err, context.DeadlineExceeded) {
					t.Fatal(err)
				}
			default:
				if !errors.Is(err, ErrDenied) {
					t.Fatal(err)
				}
			}
		})
	}
}
