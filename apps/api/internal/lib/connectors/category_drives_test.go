package connectors

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"golang.org/x/oauth2"
)

func categoryClient(t *testing.T, transport driveHTTP) (context.Context, *gdriveConnector) {
	ctx := context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: transport})
	return ctx, &gdriveConnector{rootFolder: "root", tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "fake"})}
}

func TestCategoryDrivesPagination(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		started := false
		ctx, c := categoryClient(t, func(r *http.Request) (*http.Response, error) {
			q := r.URL.Query()
			if r.Method != "GET" {
				t.Fatal(r.Method)
			}
			if r.URL.Path == "/drive/v3/drives" {
				if q.Has("supportsAllDrives") || q.Has("useDomainAdminAccess") || q.Has("q") {
					t.Fatal(q)
				}
				switch q.Get("pageToken") {
				case "":
					return driveReply(200, `{"drives":[{"id":"a","name":"A"}],"nextPageToken":"second"}`)
				case "second":
					return driveReply(200, `{"nextPageToken":"third"}`)
				case "third":
					return driveReply(200, `{"drives":[{"id":"b","name":"B"}]}`)
				case "loop":
					return driveReply(200, `{"nextPageToken":"loop"}`)
				}
			}
			if q.Get("driveId") != "a" || q.Get("supportsAllDrives") != "true" {
				t.Fatal(q)
			}
			switch r.URL.Path {
			case "/drive/v3/changes/startPageToken":
				if started {
					t.Fatal("restarted")
				}
				started = true
				return driveReply(200, `{"startPageToken":"mark"}`)
			case "/drive/v3/files":
				if !started || q.Get("corpora") != "drive" || q.Get("includeItemsFromAllDrives") != "true" {
					t.Fatal(q)
				}
				switch q.Get("pageToken") {
				case "":
					return driveReply(200, `{"nextPageToken":"more","files":[{"id":"x","name":"X","driveId":"a","mimeType":"text/plain","parents":["folder"]}]}`)
				case "more":
					return driveReply(200, `{"files":[]}`)
				}
			case "/drive/v3/changes":
				if q.Get("includeRemoved") != "true" || q.Get("includeItemsFromAllDrives") != "true" {
					t.Fatal(q)
				}
				switch q.Get("pageToken") {
				case "mark":
					return driveReply(200, `{"nextPageToken":"next","changes":[{"fileId":"x","removed":true},{"fileId":"y","file":{"id":"y","driveId":"a","name":"Y","mimeType":"text/plain"}}]}`)
				case "next":
					return driveReply(200, `{"newStartPageToken":"done","changes":[{"fileId":"y","file":{"id":"y","name":"Y","driveId":"b","mimeType":"text/plain"}}]}`)
				case "done":
					return driveReply(200, `{"newStartPageToken":"lost","changes":[{"changeType":"drive","driveId":"a","removed":true}]}`)
				}
			}
			t.Fatal("unexpected traversal or cursor", r.URL)
			return nil, nil
		})
		var drives []GoogleDriveSource
		token := ""
		for {
			ds, next, err := c.CategoryDrives(ctx, token)
			if err != nil {
				t.Fatal(err)
			}
			drives = append(drives, ds...)
			if next == "" {
				break
			}
			token = next
		}
		if !slices.Equal(drives, []GoogleDriveSource{{"a", "A"}, {"b", "B"}}) {
			t.Fatal(drives)
		}
		if _, _, err := c.CategoryDrives(ctx, "loop"); !errors.Is(err, ErrCategoryCursor) {
			t.Fatal(err)
		}
		c.accountID = "snapshot-isolation"
		saveParents(c.accountID, parentSnapshot{dirty: true, epoch: "user", until: time.Now().Add(parentTTL)})
		p, err := c.CategoryDrive(ctx, "a", "", "", false)
		if takeParents(c.accountID).epoch != "user" {
			t.Fatal("drive consumed user snapshot")
		}
		if err != nil || p.Next == "" || p.Watermark != "mark" || len(p.Items) != 1 {
			t.Fatal(p, err)
		}
		item := p.Items[0]
		if item.Source != "shared_drive" || item.DriveID != "a" || item.ParentID != "folder" || !slices.Contains(p.Ancestors, "folder") || !item.Unlinked || item.Prefix != "" {
			t.Fatal(item)
		}
		if _, err := c.CategoryDrive(ctx, "b", p.Next, p.Watermark, false); !errors.Is(err, ErrCategoryCursor) {
			t.Fatal(err)
		}
		p, err = c.CategoryDrive(ctx, "a", p.Next, p.Watermark, false)
		if err != nil || p.Next != "" || p.Watermark != "mark" {
			t.Fatal(p, err)
		}
		p, err = c.CategoryDrive(ctx, "a", "", p.Watermark, true)
		if err != nil || p.Next != "next" || p.Watermark != "next" || len(p.Items) != 1 || p.Items[0].ID != "y" || !slices.Equal(p.Removed, []string{"x"}) {
			t.Fatal(p, err)
		}
		p, err = c.CategoryDrive(ctx, "a", "", p.Watermark, true)
		if err != nil || p.Next != "" || p.Watermark != "done" || len(p.Items) != 0 || !slices.Equal(p.Removed, []string{"y"}) {
			t.Fatal(p, err)
		}
		p, err = c.CategoryDrive(ctx, "a", "", p.Watermark, true)
		if !errors.Is(err, ErrDenied) || p.Watermark != "" {
			t.Fatal(p, err)
		}
	})
}

func TestCategoryDrivesSources(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, c := categoryClient(t, func(r *http.Request) (*http.Response, error) {
			q := r.URL.Query()
			switch r.URL.Path {
			case "/drive/v3/files/root":
				return driveReply(200, `{"id":"actual","mimeType":"application/vnd.google-apps.folder"}`)
			case "/drive/v3/files":
				if q.Get("corpora") != "user" || q.Get("includeItemsFromAllDrives") != "true" || !strings.Contains(q.Get("fields"), "driveId") || !strings.Contains(q.Get("fields"), "owners(displayName)") || !strings.Contains(q.Get("fields"), "canDownload") {
					t.Fatal(q)
				}
				return driveReply(200, `{"files":[
 {"id":"x","name":"X","mimeType":"text/plain","driveId":"a","parents":["private"]},
 {"id":"y","name":"Y","mimeType":"text/plain","driveId":"b","parents":["private"]},
 {"id":"u","name":"U","mimeType":"text/plain","ownedByMe":true,"owners":[{"displayName":"Bob"}]},
 {"id":"s","name":"S","mimeType":"text/plain","ownedByMe":false,"owners":[{"displayName":"Alice"}],"capabilities":{"canDownload":false}},
 {"id":"z","name":"Z","mimeType":"text/plain","ownedByMe":true,"parents":["shared"]},
 {"id":"mine","name":"M","mimeType":"text/plain","parents":["actual"]}
 ]}`)
			case "/drive/v3/files/shared":
				return driveReply(200, `{"id":"shared","name":"Shared","mimeType":"application/vnd.google-apps.folder","sharedWithMeTime":"2025-01-01T00:00:00Z"}`)
			case "/drive/v3/changes":
				return driveReply(200, `{"newStartPageToken":"end","changes":[{"driveId":"a","changeType":"drive","removed":true},{"fileId":"x","file":{"id":"x","name":"X","mimeType":"text/plain","driveId":"a"}},{"fileId":"s","removed":true}]}`)
			}
			return nil, errors.New("unexpected traversal")
		})
		ctx = WithCategoryDrives(ctx, []string{"a"})
		p, err := c.CategoryGoogle(ctx, "", "start", false)
		if err != nil || len(p.Items) != 5 {
			t.Fatal(p, err)
		}
		want := map[string]string{"y": "shared_with_me", "s": "shared_with_me", "z": "shared_with_me", "mine": "my_drive", "u": "unlinked"}
		for _, item := range p.Items {
			if (item.ID == "s" && item.Owner != "Alice") || (item.ID == "u" && item.Owner != "") {
				t.Fatal(item)
			}
			if item.NoDownload != (item.ID == "s") || item.Source != want[item.ID] || item.Unlinked != (item.Source != "my_drive") || item.Prefix != "" || (item.ID == "y" && item.DriveID != "b") {
				t.Fatal(item)
			}
			delete(want, item.ID)
		}
		if len(want) > 0 {
			t.Fatal(want)
		}
		other := &gdriveConnector{accountID: "other", rootFolder: "root", tokenSrc: c.tokenSrc}
		second, err := other.CategoryGoogle(WithCategoryDrives(ctx, []string{"b"}), "", "start", false)
		if err != nil || len(second.Items) != 5 || !slices.ContainsFunc(second.Items, func(i MetadataItem) bool { return i.ID == "x" && i.Source == "shared_with_me" && i.DriveID == "a" }) || slices.ContainsFunc(second.Items, func(i MetadataItem) bool { return i.ID == "y" }) {
			t.Fatal(second, err)
		}
		p, err = c.CategoryGoogle(ctx, "", "start", true)
		if err != nil || !p.DrivesChanged || !slices.Equal(p.RemovedDrives, []string{"a"}) || len(p.Items) != 0 || !slices.Contains(p.Removed, "s") || !slices.Contains(p.Removed, "x") {
			t.Fatal(p, err)
		}
	})
}

func TestCategoryDrivesDenied(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		for _, tc := range []struct {
			status int
			body   string
			want   error
		}{
			{403, `{"error":{"errors":[{"reason":"userRateLimitExceeded"}]}}`, ErrCategoryQuota},
			{403, "{}", ErrDenied}, {404, "{}", ErrDenied}, {401, "{}", ErrGoogleAccountDenied}, {410, "{}", ErrCategoryCursor}, {503, "{}", nil},
		} {
			ctx, c := categoryClient(t, func(*http.Request) (*http.Response, error) { return driveReply(tc.status, tc.body) })
			p, err := c.CategoryDrive(ctx, "a", "", "mark", true)
			if err == nil || p.Watermark != "" || len(p.Items) > 0 || (tc.want != nil && !errors.Is(err, tc.want)) || errors.Is(err, ErrDenied) != (tc.want == ErrDenied || tc.want == ErrGoogleAccountDenied) || errors.Is(err, ErrGoogleAccountDenied) != (tc.status == 401) || errors.Is(err, ErrGoogleQuota) != (tc.want == ErrCategoryQuota) {
				t.Fatal(tc, err, p)
			}
		}
	})
}

func TestCategoryDrivesCustomRoot(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, c := categoryClient(t, func(r *http.Request) (*http.Response, error) {
			switch r.URL.Path {
			case "/drive/v3/files/configured":
				return driveReply(200, `{"id":"configured","mimeType":"application/vnd.google-apps.folder"}`)
			case "/drive/v3/files":
				return driveReply(200, `{"files":[{"id":"a","name":"X","mimeType":"text/plain","ownedByMe":false},{"id":"b","name":"B","mimeType":"text/plain","driveId":"d"},{"id":"inside","parents":["configured"],"mimeType":"text/plain","name":"I"}]}`)
			}
			t.Fatal(r.URL)
			return nil, nil
		})
		c.rootFolder = "configured"
		if _, _, err := c.CategoryDrives(ctx, ""); !errors.Is(err, ErrDenied) {
			t.Fatal(err)
		}
		if _, err := c.CategoryDrive(ctx, "a", "", "", false); !errors.Is(err, ErrDenied) {
			t.Fatal(err)
		}
		p, err := c.CategoryGoogle(ctx, "", "mark", false)
		if err != nil || len(p.Items) != 1 || p.Items[0].ID != "inside" || p.Items[0].Source != "my_drive" {
			t.Fatal(p, err)
		}
	})
}

type revokedCategoryGrant struct{}

func (revokedCategoryGrant) Token() (*oauth2.Token, error) {
	return nil, &oauth2.RetrieveError{ErrorCode: "invalid_grant"}
}

func TestCategoryDrivesInvalidGrant(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, c := categoryClient(t, func(r *http.Request) (*http.Response, error) { t.Fatal("unexpected network request"); return nil, nil })
		c.tokenSrc = revokedCategoryGrant{}
		_, _, err := c.CategoryDrives(ctx, "")
		if !errors.Is(err, ErrGoogleAccountDenied) || !errors.Is(err, ErrDenied) {
			t.Fatal(err)
		}
		_, err = c.CategoryDrive(ctx, "a", "", "mark", true)
		if !errors.Is(err, ErrGoogleAccountDenied) || !errors.Is(err, ErrDenied) {
			t.Fatal(err)
		}
	})
}
