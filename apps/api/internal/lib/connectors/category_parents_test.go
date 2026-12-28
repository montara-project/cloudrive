package connectors

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/google/uuid"
	"golang.org/x/oauth2"
)

func TestCategoryGoogleSnapshot(t *testing.T) {
	for _, mode := range []string{"hit", "epoch", "credentials", "account", "config", "forgot", "expired", "shared", "moved", "revoked", "timeout", "missing", "root", "changed root", "delta", "quota"} {
		t.Run(mode, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				account := AccountInput{ID: uuid.New()}
				original := account.ID
				defer func() { takeParents(original.String()); takeParents(account.ID.String()) }()
				creds := Credentials{"refresh_token": "test"}
				build := func() *gdriveConnector {
					c, err := newGoogleDriveConnector(&Registry{GoogleClientID: "client", GoogleClientSecret: "secret"}, account, creds)
					if err != nil {
						t.Fatal(err)
					}
					c.tokenSrc = oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "test"})
					return c
				}
				second := false
				reads, probes, roots := 0, 0, 0
				transport := driveHTTP(func(r *http.Request) (*http.Response, error) {
					switch r.URL.Path {
					case "/drive/v3/files/root":
						roots++
						if second && mode == "root" {
							return driveReply(403, "{}")
						}
						if second && mode == "changed root" {
							return driveReply(200, `{"id":"different","mimeType":"application/vnd.google-apps.folder"}`)
						}
						return driveReply(200, `{"id":"actual","mimeType":"application/vnd.google-apps.folder"}`)
					case "/drive/v3/changes/startPageToken":
						return driveReply(200, `{"startPageToken":"start"}`)
					case "/drive/v3/files":
						if r.URL.Query().Get("includeItemsFromAllDrives") != "true" || r.URL.Query().Get("corpora") != "user" {
							t.Error("unexpected user corpus")
						}
						if second {
							if r.URL.Query().Get("pageToken") != "two" {
								t.Error("bad cursor")
							}
							return driveReply(200, `{"files":[{"id":"b","name":"b","mimeType":"text/plain","parents":["leaf"]}]}`)
						}
						return driveReply(200, `{"nextPageToken":"two","files":[{"id":"a","name":"a","mimeType":"text/plain","parents":["leaf"]}]}`)
					case "/drive/v3/changes":
						probes++
						switch mode {
						case "delta":
							return driveReply(200, `{"newStartPageToken":"end","changes":[{"removed":true,"fileId":"middle"}]}`)
						case "timeout":
							return nil, context.DeadlineExceeded
						case "quota":
							return driveReply(429, "{}")
						case "revoked", "moved":
							return driveReply(200, `{"newStartPageToken":"end","changes":[{"removed":true}]}`)
						}
						return driveReply(200, `{"newStartPageToken":"end","changes":[]}`)
					}
					id := strings.TrimPrefix(r.URL.Path, "/drive/v3/files/")
					reads++
					if second && mode == "revoked" {
						return driveReply(403, "{}")
					}
					if !second && mode == "missing" {
						return driveReply(404, "{}")
					}
					parent := map[string]string{"leaf": "middle", "middle": "top", "top": "actual"}[id]
					if second && mode == "moved" {
						parent = ""
					}
					if parent == "" {
						return driveReply(404, "{}")
					}
					return driveReply(200, fmt.Sprintf(`{"id":"%s","name":"dir","mimeType":"application/vnd.google-apps.folder","ownedByMe":true,"shared":%t,"parents":["%s"]}`, id, mode == "shared", parent))
				})
				ctx := WithCategoryScope(context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: transport}), "epoch")
				first, err := build().CategoryGoogle(ctx, "", "", false)
				if err != nil || first.Next != "user-v2:two" {
					t.Fatal(first, err)
				}
				if mode == "missing" {
					if len(first.Items) != 1 || first.Items[0].Source != "unlinked" || first.Partial {
						t.Fatal(first)
					}
				} else if reads != 3 || len(first.Items) != 1 {
					t.Fatal(first, reads)
				}
				second = true
				reads = 0
				switch mode {
				case "delta":
					delta, err := build().CategoryGoogle(ctx, "", first.Watermark, true)
					if err != nil || len(delta.Removed) != 1 || len(takeParents(original.String()).parents) != 0 {
						t.Fatal(delta, err)
					}
					return
				case "epoch":
					ctx = WithCategoryScope(ctx, "new")
				case "credentials":
					creds["refresh_token"] = "other"
				case "account":
					account.ID = uuid.New()
				case "config":
					account.Settings = []byte(`{"different":true}`)
				case "forgot":
					new(Registry).Forget(account.ID)
				case "expired":
					time.Sleep(parentTTL)
				}
				page, err := build().CategoryGoogle(ctx, first.Next, first.Watermark, false)
				if roots != 2 {
					t.Fatal("root not revalidated")
				}
				wantErr := map[string]error{"quota": ErrGoogleQuota, "timeout": context.DeadlineExceeded, "root": ErrDenied}[mode]
				if wantErr != nil {
					if !errors.Is(err, wantErr) || len(page.Items) != 0 || page.Next != "" {
						t.Fatal(err, page)
					}
					if len(takeParents(original.String()).parents) != 0 {
						t.Fatal("failed request retained snapshot")
					}
					return
				}
				if err != nil {
					t.Fatal(err)
				}
				if mode == "moved" || mode == "changed root" || mode == "revoked" {
					if len(page.Items) != 1 || page.Items[0].Source != "unlinked" || page.Items[0].Prefix != "" || reads == 0 {
						t.Fatal(page, reads)
					}
					return
				}
				if len(page.Items) != 1 || len(page.Ancestors) != 3 || page.Items[0].Prefix != "dir/dir/dir/" {
					t.Fatal(page)
				}
				if mode == "hit" {
					if reads != 0 || probes != 1 {
						t.Fatal(reads, probes)
					}
				} else if reads != 3 || probes != 0 {
					t.Fatal(reads, probes)
				}
			})
		})
	}
}

func TestCategoryGoogleOldCursor(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		transport := driveHTTP(func(r *http.Request) (*http.Response, error) {
			if r.URL.Path != "/drive/v3/files/root" {
				t.Error("legacy cursor reached changed listing")
			}
			return driveReply(200, `{"id":"actual","mimeType":"application/vnd.google-apps.folder"}`)
		})
		ctx := context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: transport})
		c := &gdriveConnector{rootFolder: "root", tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "test"})}
		if _, err := c.CategoryGoogle(ctx, "legacy", "mark", false); !errors.Is(err, ErrCategoryCursor) {
			t.Fatal(err)
		}
	})
}

func TestCategoryGoogleParentBounds(t *testing.T) {
	var snapshot parentSnapshot
	cache := map[string]*categoryLookup{}
	private := false
	for i := range parentLimit + 10 {
		id := fmt.Sprint(i)
		cache[id] = &categoryLookup{file: categoryFile{driveFile: driveFile{ID: id, MimeType: folderMime}, OwnedByMe: new(true), Shared: &private}}
	}
	snapshot.collect(cache)
	if len(snapshot.parents) != parentLimit {
		t.Fatal(len(snapshot.parents))
	}
	snapshot.until = time.Now().Add(parentTTL)
	var saved int
	for i := range snapshotLimit + 1 {
		saveParents(fmt.Sprint(i), snapshot)
	}
	for i := range snapshotLimit + 1 {
		if len(takeParents(fmt.Sprint(i)).parents) > 0 {
			saved++
		}
	}
	if saved != snapshotLimit {
		t.Fatal(saved)
	}
}

// Each round simulates one turn per account, 74 seconds apart. A change
// disables reuse only for the affected scan. Clean hits never extend TTL.
func TestCategoryGoogle300Accounts(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var wg sync.WaitGroup
		for i := range 300 {
			wg.Go(func() {
				id := uuid.New()
				defer takeParents(id.String())
				dirty := i%2 == 0
				var round, probes, reads, roots int
				transport := driveHTTP(func(r *http.Request) (*http.Response, error) {
					switch r.URL.Path {
					case "/drive/v3/files/root":
						roots++
						return driveReply(200, `{"id":"actual","mimeType":"application/vnd.google-apps.folder"}`)
					case "/drive/v3/changes/startPageToken":
						return driveReply(200, `{"startPageToken":"start"}`)
					case "/drive/v3/files":
						return driveReply(200, fmt.Sprintf(`{"nextPageToken":"p%d","files":[{"id":"f%d","name":"test","mimeType":"text/plain","parents":["leaf"]}]}`, round+1, round))
					case "/drive/v3/changes":
						probes++
						if dirty && round == 1 {
							return driveReply(200, `{"newStartPageToken":"end","changes":[{"removed":true}]}`)
						}
						return driveReply(200, `{"newStartPageToken":"end","changes":[]}`)
					case "/drive/v3/files/leaf":
						reads++
						if dirty && round == 3 {
							return driveReply(403, "{}")
						}
						return driveReply(200, `{"id":"leaf","name":"dir","mimeType":"application/vnd.google-apps.folder","ownedByMe":true,"shared":false,"parents":["actual"]}`)
					}
					return nil, errors.New("unexpected request")
				})
				ctx := WithCategoryScope(context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: transport}), "epoch")
				c := &gdriveConnector{accountID: id.String(), categoryScope: [32]byte{1}, rootFolder: "root", tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "test"})}
				var page GoogleCategoryPage
				for round = 0; round < 4; round++ {
					if round > 0 {
						time.Sleep(74 * time.Second)
					}
					var err error
					page, err = c.CategoryGoogle(ctx, page.Next, page.Watermark, false)
					if dirty && round == 3 {
						if err != nil || len(page.Items) != 1 || page.Items[0].Source != "unlinked" || !page.Items[0].Unlinked || page.Items[0].Prefix != "" {
							t.Errorf("revocation missed: %v", err)
						}
					} else if err != nil || len(page.Items) != 1 {
						t.Errorf("round %d: %v", round, err)
						return
					}
				}
				if roots != 4 || dirty && (probes != 1 || reads != 4) || !dirty && (probes != 2 || reads != 2) {
					t.Errorf("dirty=%t roots=%d probes=%d reads=%d", dirty, roots, probes, reads)
				}
			})
		}
		wg.Wait()
	})
}

func TestCategoryGoogleParentAccess(t *testing.T) {
	const denied = `{"error":{"code":403,"errors":[{"reason":"insufficientFilePermissions"}]}}`
	const restricted = `{"id":"parent","name":"private","parents":["actual"],"mimeType":"application/vnd.google-apps.folder","capabilities":{"canListChildren":false}}`
	const files = `{"files":[
 {"id":"own","name":"own","mimeType":"text/plain","parents":["actual"]},
 {"id":"shared","name":"shared","mimeType":"text/plain","ownedByMe":false,"parents":["parent"]},
 {"id":"orphan","name":"orphan","mimeType":"text/plain","ownedByMe":true,"parents":["parent"]}
 ]}`
	for _, tc := range []struct {
		name, root string
		status     int
		body       string
		want       error
	}{
		{"parent", "root", 403, denied, nil},
		{"capability", "root", 200, restricted, nil},
		{"custom-parent", "actual", 403, denied, ErrDenied},
		{"custom-capability", "actual", 200, restricted, ErrDenied},
		{"unauthorized", "root", 401, "{}", ErrGoogleAccountDenied},
		{"scope", "root", 403, `{"error":{"errors":[{"reason":"insufficientPermissions"}]}}`, ErrGoogleAccountDenied},
		{"quota", "root", 403, `{"error":{"errors":[{"reason":"userRateLimitExceeded"}]}}`, ErrGoogleQuota},
	} {
		t.Run(tc.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				reads := 0
				ctx, c := categoryClient(t, func(r *http.Request) (*http.Response, error) {
					switch r.URL.Path {
					case "/drive/v3/files/" + tc.root:
						return driveReply(200, `{"id":"actual","mimeType":"application/vnd.google-apps.folder"}`)
					case "/drive/v3/files":
						return driveReply(200, files)
					case "/drive/v3/files/parent":
						reads++
						return driveReply(tc.status, tc.body)
					}
					return nil, errors.New("unexpected request")
				})
				c.rootFolder = tc.root
				page, err := c.CategoryGoogle(ctx, "", "mark", false)
				if reads != 1 {
					t.Fatalf("parent GETs %d", reads)
				}
				if tc.want != nil {
					if !errors.Is(err, tc.want) || len(page.Items) != 0 || page.Watermark != "" {
						t.Fatal(page, err)
					}
					return
				}
				if err != nil || len(page.Items) != 3 || page.Watermark != "mark" || page.Partial {
					t.Fatal(page, err)
				}
				want := map[string]string{"own": "my_drive", "shared": "shared_with_me", "orphan": "unlinked"}
				for _, item := range page.Items {
					if item.Source != want[item.ID] || item.Prefix != "" || item.Unlinked != (item.ID != "own") || item.Key != item.Name {
						t.Fatal(item)
					}
					delete(want, item.ID)
				}
			})
		})
	}
}
