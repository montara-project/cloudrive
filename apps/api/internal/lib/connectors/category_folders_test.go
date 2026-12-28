package connectors

import (
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
)

func TestCategoryFolderEvents(t *testing.T) {
	const reply = `{"id":"dir","name":"Dir","mimeType":"application/vnd.google-apps.folder","parents":["me"],"ownedByMe":%t,"trashed":%t}`
	for _, c := range []struct {
		name              string
		owned, trashed    bool
		status            int
		listing           string
		want              error
		rescan, untouched bool
		items             int
	}{
		{name: "relisted", owned: true, status: 200, items: 1, listing: `{"files":[{"id":"f","name":"f","mimeType":"text/plain","parents":["dir"]}]}`},
		{name: "foreign", status: 200, untouched: true},
		{name: "trashed", owned: true, trashed: true, status: 200},
		{name: "incomplete", owned: true, status: 200, listing: `{"incompleteSearch":true}`, rescan: true},
		{name: "endless", owned: true, status: 200, listing: `{"nextPageToken":"%d"}`, rescan: true},
		{name: "missing", owned: true, status: 404, listing: `{}`, rescan: true},
		{name: "folder denied", owned: true, status: 403, listing: `{}`, rescan: true},
		{name: "account denied", owned: true, status: 401, listing: `{}`, want: ErrGoogleAccountDenied},
		{name: "quota", owned: true, status: 429, listing: `{}`, want: ErrGoogleQuota},
		{name: "unavailable", owned: true, status: 503, listing: `{}`, want: errors.ErrUnsupported},
	} {
		t.Run(c.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				lists := 0
				dir := fmt.Sprintf(reply, c.owned, c.trashed)
				ctx, conn := categoryClient(t, func(r *http.Request) (*http.Response, error) {
					switch r.URL.Path {
					case "/drive/v3/files/root":
						return driveReply(200, `{"id":"me","mimeType":"application/vnd.google-apps.folder"}`)
					case "/drive/v3/changes":
						return driveReply(200, `{"newStartPageToken":"end","changes":[{"fileId":"dir","file":`+dir+`}]}`)
					case "/drive/v3/files/dir":
						return driveReply(200, dir)
					case "/drive/v3/files":
						lists++
						if !strings.HasPrefix(r.URL.Query().Get("q"), "'dir' in parents") {
							t.Error("unexpected query")
						}
						return driveReply(c.status, strings.ReplaceAll(c.listing, "%d", fmt.Sprint(lists)))
					}
					t.Error("unexpected request", r.URL.Path)
					return driveReply(404, `{}`)
				})
				page, err := conn.CategoryGoogle(ctx, "", "start", true)
				if c.want != nil {
					// The caller keeps its cursor, so nothing may be published.
					if err == nil || c.want != errors.ErrUnsupported && !errors.Is(err, c.want) || page.Watermark != "" || len(page.Items) != 0 {
						t.Fatal(page, err)
					}
					return
				}
				if err != nil || page.Rescan != c.rescan || len(page.Items) != c.items || lists > subtreeLists ||
					slices.Contains(page.ChangedFolders, "dir") != c.untouched || slices.Contains(page.Removed, "dir") != c.trashed {
					t.Fatalf("%+v lists=%d err=%v", page, lists, err)
				}
				digest := page.Folders["dir"].Digest
				if (digest != 0) != (c.owned && !c.trashed) {
					t.Fatal("digest", page.Folders)
				}
				before := lists
				known := WithCategoryFolders(ctx, func(id string, d uint64) bool { return id == "dir" && d == digest })
				again, err := conn.CategoryGoogle(known, "", "start", true)
				if err != nil || digest != 0 && (lists != before || again.Rescan || len(again.Items) != 0) {
					t.Fatal("unchanged folder was listed again", err)
				}
			})
		})
	}
}
