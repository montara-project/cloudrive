package connectors

import (
	"context"
	"errors"
	"io"
	"net/http"
	"testing"
)

func TestBalanceOwnershipWrites(t *testing.T) {
	owned := BalanceFile{ID: "doc", OwnedByMe: true, CanShare: true}
	to := PoolIdentity{PermissionID: "p", Email: "pat@example.test"}
	const grant = "/drive/v3/files/doc/permissions/p"
	for name, tc := range map[string]struct {
		call                       func(context.Context, *gdriveConnector) error
		method, path, body, params string
	}{
		"offer new": {func(ctx context.Context, c *gdriveConnector) error {
			return c.BalanceOffer(ctx, owned, to, BalanceAccess{}, false)
		}, "POST", "/drive/v3/files/doc/permissions", `{"emailAddress":"pat@example.test","pendingOwner":true,"role":"writer","type":"user"}`, "supportsAllDrives=true"},
		"offer reader": {func(ctx context.Context, c *gdriveConnector) error {
			return c.BalanceOffer(ctx, owned, to, BalanceAccess{Role: "reader"}, false)
		}, "PATCH", grant, `{"pendingOwner":true,"role":"writer"}`, "supportsAllDrives=true"},
		"direct": {func(ctx context.Context, c *gdriveConnector) error {
			return c.BalanceOffer(ctx, owned, to, BalanceAccess{Role: "writer"}, true)
		}, "PATCH", grant, `{"role":"owner"}`, "supportsAllDrives=true&transferOwnership=true"},
		"accept": {func(ctx context.Context, c *gdriveConnector) error {
			return c.BalanceAccept(ctx, BalanceFile{ID: "doc"}, "p")
		}, "PATCH", grant, `{"role":"owner"}`, "supportsAllDrives=true&transferOwnership=true"},
		"withdraw restores": {func(ctx context.Context, c *gdriveConnector) error {
			return c.BalanceWithdraw(ctx, owned, "p", "reader")
		},
			"PATCH", grant, `{"pendingOwner":false,"role":"reader"}`, "supportsAllDrives=true"},
		"withdraw removes own grant": {func(ctx context.Context, c *gdriveConnector) error { return c.BalanceWithdraw(ctx, owned, "p", "") },
			"DELETE", grant, "", "supportsAllDrives=true"},
	} {
		t.Run(name, func(t *testing.T) {
			calls := 0
			ctx, c := metadataTest("root", func(r *http.Request) (*http.Response, error) {
				calls++
				var body []byte
				if r.Body != nil {
					body, _ = io.ReadAll(r.Body)
				}
				if r.Method != tc.method || r.URL.Path != tc.path || string(body) != tc.body || r.URL.RawQuery != tc.params {
					t.Errorf("%s %s?%s %s", r.Method, r.URL.Path, r.URL.RawQuery, body)
				}
				return driveReply(200, `{}`)
			})
			if err := tc.call(ctx, c); err != nil || calls != 1 {
				t.Fatal(err, calls)
			}
		})
	}
	ctx, c := metadataTest("root", func(r *http.Request) (*http.Response, error) {
		t.Errorf("unexpected request %s", r.URL)
		return driveReply(200, `{}`)
	})
	const blob = "cloudrive-0b0ea2d4-6a3c-4f6e-9d53-2f0c8a7f1e11"
	for _, err := range []error{
		c.BalanceOffer(ctx, BalanceFile{ID: "doc", CanShare: true}, to, BalanceAccess{}, false),
		c.BalanceOffer(ctx, BalanceFile{ID: "doc", OwnedByMe: true}, to, BalanceAccess{}, false),
		c.BalanceOffer(ctx, owned, to, BalanceAccess{Role: "writer", Pending: true}, false),
		c.BalanceOffer(ctx, owned, to, BalanceAccess{Role: "owner"}, true),
		c.BalanceAccept(ctx, owned, "p"),
		c.BalanceOffer(ctx, BalanceFile{ID: "doc", Name: blob, OwnedByMe: true, CanShare: true}, to, BalanceAccess{}, false),
		c.BalanceAccept(ctx, BalanceFile{ID: "doc", Name: blob}, "p"),
		c.BalanceWithdraw(ctx, BalanceFile{ID: "doc"}, "p", ""),
		c.BalanceWithdraw(ctx, owned, "p", "owner"),
	} {
		if !errors.Is(err, ErrDenied) {
			t.Error(err)
		}
	}
	ctx, c = metadataTest("custom", nil)
	if err := c.BalanceAccept(ctx, BalanceFile{ID: "doc"}, "p"); !errors.Is(err, ErrNotSupported) {
		t.Error(err)
	}
}

func TestBalanceFileFailsClosed(t *testing.T) {
	for body, want := range map[string]error{
		`{"id":"doc","name":"a","mimeType":"text/plain","trashed":false,"ownedByMe":true,"owners":[{"permissionId":"me"}],"size":"5","quotaBytesUsed":"7","md5Checksum":"m","parents":["x"]}`: nil,
		`{"id":"doc","name":"a","mimeType":"text/plain","ownedByMe":true,"owners":[{"permissionId":"me"}]}`:                                                                                   ErrPoolUnavailable,
		`{"id":"doc","name":"a","mimeType":"text/plain","trashed":false,"owners":[{"permissionId":"me"}]}`:                                                                                    ErrPoolUnavailable,
		`{"id":"doc","name":"a","mimeType":"text/plain","trashed":false,"ownedByMe":true}`:                                                                                                    ErrPoolUnavailable,
		`{"id":"doc","name":"a","mimeType":"text/plain","trashed":true,"ownedByMe":true,"owners":[{"permissionId":"me"}]}`:                                                                    ErrMissing,
		`{"id":"doc","name":"a","mimeType":"text/plain","trashed":false,"driveId":"d"}`:                                                                                                       ErrNotSupported,
		`{"id":"doc","mimeType":"application/vnd.google-apps.shortcut","trashed":false}`:                                                                                                      ErrNotSupported,
	} {
		ctx, c := metadataTest("root", func(*http.Request) (*http.Response, error) { return driveReply(200, body) })
		f, err := c.BalanceFile(ctx, "doc")
		if !errors.Is(err, want) || want == nil && (f.Size != 5 || f.Quota != 7 || f.ParentID != "x" || f.Owner != "me" || !f.OwnedByMe) {
			t.Errorf("%s: %v %+v", body, err, f)
		}
	}
	// No grant is an answer. Any other failure is not.
	for status, want := range map[int]error{404: nil, 403: ErrDenied, 500: ErrPoolUnavailable} {
		ctx, c := metadataTest("root", func(*http.Request) (*http.Response, error) { return driveReply(status, `{}`) })
		if a, err := c.BalanceAccess(ctx, "doc", "p"); !errors.Is(err, want) || a != (BalanceAccess{}) {
			t.Error(status, a, err)
		}
	}
}
