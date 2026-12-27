package connectors

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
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
						if r.URL.Query().Get("includeItemsFromAllDrives") != "false" {
							t.Error("unexpected shared drives")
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
				if err != nil || first.Next != "my-drive-v1:two" {
					t.Fatal(first, err)
				}
				if mode == "missing" {
					if len(first.Items) != 0 || first.Partial {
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
				wantErr := map[string]error{"quota": ErrGoogleQuota, "timeout": context.DeadlineExceeded, "revoked": ErrDenied, "root": ErrDenied}[mode]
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
				if mode == "moved" || mode == "changed root" {
					if len(page.Items) != 0 || reads == 0 {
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
		cache[id] = &categoryLookup{file: categoryFolder{driveFile: driveFile{ID: id, MimeType: folderMime}, OwnedByMe: true, Shared: &private}}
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
