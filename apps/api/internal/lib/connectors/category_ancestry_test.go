package connectors

import (
	"net/http"
	"slices"
	"testing"
	"testing/synctest"
)

// Only folders this account could read count, never a bare parent reference.
func TestCategoryGoogleAncestry(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		const folder = `,"mimeType":"application/vnd.google-apps.folder"`
		ctx, c := categoryClient(t, func(r *http.Request) (*http.Response, error) {
			switch r.URL.Path {
			case "/drive/v3/files/root":
				return driveReply(200, `{"id":"me"`+folder+`}`)
			case "/drive/v3/changes/startPageToken":
				return driveReply(200, `{"startPageToken":"mark"}`)
			case "/drive/v3/files":
				return driveReply(200, `{"files":[
 {"id":"deep","name":"deep","mimeType":"text/plain","parents":["sub"]},
 {"id":"loose","name":"loose","mimeType":"text/plain","parents":["private"]},
 {"id":"locked","name":"locked","mimeType":"text/plain","parents":["nolist"]},
 {"id":"mine","name":"mine","mimeType":"text/plain","parents":["own"]},
 {"id":"top","name":"top","mimeType":"text/plain","parents":["me"]},
 {"id":"member","name":"member","mimeType":"text/plain","driveId":"d","parents":["pool"]}]}`)
			case "/drive/v3/files/sub":
				return driveReply(200, `{"id":"sub","name":"Sub","parents":["pool"]`+folder+`}`)
			case "/drive/v3/files/pool":
				return driveReply(200, `{"id":"pool","name":"Pool","ownedByMe":false,"parents":["private"]`+folder+`}`)
			case "/drive/v3/files/nolist":
				return driveReply(200, `{"id":"nolist","name":"N","capabilities":{"canListChildren":false}`+folder+`}`)
			case "/drive/v3/files/own":
				return driveReply(200, `{"id":"own","name":"Own","parents":["me"]`+folder+`}`)
			}
			return driveReply(404, `{}`)
		})
		page, err := c.CategoryGoogle(ctx, "", "", false)
		if err != nil || len(page.Items) != 6 {
			t.Fatal(page, err)
		}
		want := map[string][]string{"deep": {"sub", "pool"}, "mine": {"own"}}
		for _, item := range page.Items {
			if !slices.Equal(item.Ancestors, want[item.ID]) {
				t.Fatal(item.ID, item.Ancestors)
			}
		}
		// Unreadable parents still invalidate the index when they change.
		if !slices.Contains(page.Ancestors, "private") {
			t.Fatal(page.Ancestors)
		}
	})
}
