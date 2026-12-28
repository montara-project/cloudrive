package connectors

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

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
			page, err := c.CategoryGoogle(ctx, "user-v2:page", "first", false)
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

func TestCategoryGoogleManyParents(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var active, reads atomic.Int32
		transport := driveHTTP(func(r *http.Request) (*http.Response, error) {
			if active.Add(1) > 6 {
				t.Error("too many concurrent calls")
			}
			defer active.Add(-1)
			select {
			case <-r.Context().Done():
				return nil, r.Context().Err()
			case <-time.After(300 * time.Millisecond):
			}
			switch r.URL.Path {
			case "/drive/v3/files/root":
				return driveReply(200, `{"id":"actual","mimeType":"application/vnd.google-apps.folder"}`)
			case "/drive/v3/changes/startPageToken":
				return driveReply(200, `{"startPageToken":"start"}`)
			case "/drive/v3/files":
				if r.URL.Query().Get("pageSize") != "24" {
					t.Error("unexpected page size")
				}
				var files []string
				for i := range 24 {
					files = append(files, fmt.Sprintf(`{"id":"f%d","name":"x","mimeType":"text/plain","parents":["p%d_10"]}`, i, i))
				}
				return driveReply(200, `{"nextPageToken":"more","files":[`+strings.Join(files, ",")+`]}`)
			}
			id := strings.TrimPrefix(r.URL.Path, "/drive/v3/files/")
			reads.Add(1)
			parent := "actual"
			if id != "shared" {
				var i, depth int
				if _, err := fmt.Sscanf(id, "p%d_%d", &i, &depth); err != nil {
					return nil, err
				}
				parent = fmt.Sprintf("p%d_%d", i, depth-1)
				if depth == 1 {
					parent = "shared"
				}
			}
			return driveReply(200, fmt.Sprintf(`{"id":"%s","name":"dir","mimeType":"application/vnd.google-apps.folder","parents":["%s"]}`, id, parent))
		})
		ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
		defer cancel()
		ctx = context.WithValue(ctx, oauth2.HTTPClient, &http.Client{Transport: transport})
		c := &gdriveConnector{rootFolder: "root", tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "fake"})}
		start := time.Now()
		page, err := c.CategoryGoogle(ctx, "", "", false)
		t.Log("simulated elapsed", time.Since(start))
		if err != nil || page.Partial || page.Next != "user-v2:more" || page.Watermark != "start" || len(page.Items) != 24 || len(page.Ancestors) != 264 || reads.Load() != 241 {
			t.Fatalf("err=%v next=%q items=%d ancestor reads=%d", err, page.Next, len(page.Items), reads.Load())
		}
	})
}

func TestCategoryGoogleTerminalAndTransient(t *testing.T) {
	const good = `{"id":"good","name":"ok","mimeType":"text/plain","parents":["actual"]}`
	const slash = `{"id":"slash","name":"bad/name","mimeType":"text/plain","parents":["actual"]}`
	const orphan = `{"id":"orphan","name":"child","mimeType":"text/plain","parents":["missing"]}`
	for _, status := range []int{403, 404, 429, 503} {
		for _, delta := range []bool{false, true} {
			t.Run(fmt.Sprintf("%d/delta=%t", status, delta), func(t *testing.T) {
				synctest.Test(t, func(t *testing.T) {
					transport := driveHTTP(func(r *http.Request) (*http.Response, error) {
						switch r.URL.Path {
						case "/drive/v3/files/root":
							return driveReply(200, `{"id":"actual","mimeType":"application/vnd.google-apps.folder"}`)
						case "/drive/v3/files":
							return driveReply(200, `{"files":[`+good+","+slash+","+orphan+`]}`)
						case "/drive/v3/changes":
							return driveReply(200, `{"newStartPageToken":"done","changes":[{"fileId":"good","file":`+good+`},{"fileId":"slash","file":`+slash+`},{"fileId":"orphan","file":`+orphan+`}]}`)
						case "/drive/v3/files/missing":
							return driveReply(status, `{}`)
						}
						return nil, errors.New("unexpected request")
					})
					ctx := context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: transport})
					c := &gdriveConnector{rootFolder: "root", tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "fake"})}
					page, err := c.CategoryGoogle(ctx, "", "start", delta)
					if status != 404 && status != 403 {
						if err == nil || page.Watermark != "" || len(page.Items) != 0 || status == 429 && !errors.Is(err, ErrGoogleQuota) {
							t.Fatal(page, err)
						}
						return
					}
					sources := map[string]string{}
					for _, item := range page.Items {
						sources[item.ID] = item.Source
					}
					if err != nil || page.Partial || len(page.Items) != 2 || sources["good"] != "my_drive" || sources["orphan"] != "unlinked" {
						t.Fatal(page, err)
					}
					if delta && (page.Watermark != "done" || !slices.Contains(page.Removed, "slash") || slices.Contains(page.Removed, "orphan")) {
						t.Fatal(page)
					}
				})
			})
		}
	}
}
