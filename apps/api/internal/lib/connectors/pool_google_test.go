package connectors

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"net/http"
	"strings"
	"testing"

	"golang.org/x/oauth2"
)

var _ GooglePoolSource = (*gdriveConnector)(nil)

type poolJSON map[string]any

func poolFixture(id string, patch poolJSON) poolJSON {
	f := poolJSON{
		"id": id, "name": "Name " + id, "mimeType": folderMime, "parents": []string{"top"}, "trashed": false,
		"ownedByMe": true, "shared": true, "modifiedTime": "2026-01-01T00:00:00Z",
		"owners":       []poolJSON{{"permissionId": "p1", "emailAddress": "owner@gmail.com", "displayName": "Owner"}},
		"capabilities": poolJSON{"canDownload": true, "canListChildren": true, "canAddChildren": true},
	}
	maps.Copy(f, patch)
	return f
}

// poolMock serves fixed replies by path and fails on any write or other host.
func poolMock(t *testing.T, replies map[string]any) (context.Context, *gdriveConnector) {
	return categoryClient(t, func(r *http.Request) (*http.Response, error) {
		if r.Method != http.MethodGet || r.URL.Host != "www.googleapis.com" {
			t.Errorf("unexpected request %s %s", r.Method, r.URL)
		}
		switch reply := replies[strings.TrimPrefix(r.URL.Path, "/drive/v3")].(type) {
		case nil:
			return driveReply(404, `{}`)
		case int:
			return driveReply(reply, `{"error":{"message":"secret-body"}}`)
		case func(*http.Request) (*http.Response, error):
			return reply(r)
		default:
			body, err := json.Marshal(reply)
			if err != nil {
				t.Error(err)
			}
			return driveReply(200, string(body))
		}
	})
}

func poolAbout(email string, quota poolJSON) poolJSON {
	return poolJSON{"user": poolJSON{"permissionId": "p1", "emailAddress": email, "displayName": "Owner"}, "storageQuota": quota}
}

func TestPoolInspectAccess(t *testing.T) {
	root := poolJSON{"id": "rootID"}
	other := []poolJSON{{"permissionId": "p2", "emailAddress": "other@gmail.com"}}
	for name, tc := range map[string]struct {
		id      string
		folder  any
		top     any
		inDrive bool
		want    error
	}{
		"owned nested":       {folder: poolFixture("pool", nil), top: poolFixture("top", poolJSON{"parents": []string{"rootID"}}), inDrive: true},
		"owned elsewhere":    {folder: poolFixture("pool", nil), top: poolFixture("top", poolJSON{"parents": nil, "ownedByMe": false, "owners": other})},
		"owned unreadable":   {folder: poolFixture("pool", nil), top: 404},
		"owned orphan":       {folder: poolFixture("pool", poolJSON{"parents": nil})},
		"owned parent loop":  {folder: poolFixture("pool", nil), top: poolFixture("top", nil)},
		"parent rate limit":  {folder: poolFixture("pool", nil), top: 429, want: ErrGoogleQuota},
		"parent auth lost":   {folder: poolFixture("pool", nil), top: 401, want: ErrGoogleAccountDenied},
		"member":             {folder: poolFixture("pool", poolJSON{"parents": nil, "ownedByMe": false, "owners": other})},
		"trashed":            {folder: poolFixture("pool", poolJSON{"trashed": true}), want: ErrMissing},
		"no trash flag":      {folder: poolFixture("pool", poolJSON{"trashed": nil}), want: ErrPoolUnavailable},
		"no owner flag":      {folder: poolFixture("pool", poolJSON{"ownedByMe": nil}), want: ErrPoolUnavailable},
		"no owner":           {folder: poolFixture("pool", poolJSON{"owners": nil}), want: ErrPoolUnavailable},
		"other id":           {folder: poolFixture("swap", nil), want: ErrPoolUnavailable},
		"shared drive":       {folder: poolFixture("pool", poolJSON{"driveId": "d", "owners": nil}), want: ErrNotSupported},
		"shortcut":           {folder: poolFixture("pool", poolJSON{"mimeType": shortcutMime}), want: ErrNotSupported},
		"file":               {folder: poolFixture("pool", poolJSON{"mimeType": "text/plain"}), want: ErrInvalidPath},
		"root alias":         {id: "root", want: ErrInvalidPath},
		"root id":            {id: "rootID", folder: poolFixture("rootID", poolJSON{"parents": nil}), want: ErrInvalidPath},
		"bad id":             {id: "a/b", want: ErrInvalidPath},
		"gone":               {folder: 404, want: ErrMissing},
		"denied":             {folder: 403, want: ErrDenied},
		"authorization lost": {folder: 401, want: ErrGoogleAccountDenied},
		"server error":       {folder: 500, want: ErrPoolUnavailable},
	} {
		t.Run(name, func(t *testing.T) {
			id := tc.id
			if id == "" {
				id = "pool"
			}
			ctx, c := poolMock(t, map[string]any{
				"/files/" + id: tc.folder, "/files/top": tc.top, "/files/root": root,
				"/about": poolAbout("owner@gmail.com", poolJSON{"limit": "100", "usage": "40"}),
			})
			got, err := c.PoolInspect(ctx, id)
			// Exact comparison also proves that no provider text is attached.
			if err != tc.want {
				t.Fatalf("got %v, want %v", err, tc.want)
			}
			if err != nil {
				if got.ID != "" {
					t.Fatal("result returned with an error")
				}
				return
			}
			if got.InMyDrive != tc.inDrive || got.ID != "pool" || got.Owner.PermissionID == "" || !got.CanAddChildren || !got.CanListChildren ||
				got.Account != (PoolIdentity{"p1", "owner@gmail.com", "Owner"}) || got.Quota != (PoolQuota{Total: 100, Usage: 40, Free: 60, LimitKnown: true}) {
				t.Fatalf("%+v", got)
			}
			if name == "member" && (got.OwnedByMe || got.Owner.PermissionID != "p2") {
				t.Fatalf("wrong owner: %+v", got)
			}
		})
	}
}

func TestPoolCapabilitiesFailClosed(t *testing.T) {
	ctx, c := poolMock(t, map[string]any{
		"/files/pool": poolFixture("pool", poolJSON{"parents": nil, "ownedByMe": false, "capabilities": nil}),
		"/about":      poolAbout("owner@gmail.com", nil),
	})
	got, err := c.PoolInspect(ctx, "pool")
	if err != nil || got.CanAddChildren || got.CanListChildren || got.CanDownload {
		t.Fatalf("%+v %v", got, err)
	}
	if _, err = c.PoolList(ctx, "pool", ""); err != ErrDenied {
		t.Fatal(err)
	}
}

func TestPoolQuota(t *testing.T) {
	full := poolJSON{"limit": "100", "usage": "40"}
	known := PoolQuota{Total: 100, Usage: 40, Free: 60, LimitKnown: true}
	for name, tc := range map[string]struct {
		email string
		quota poolJSON
		info  any
		want  PoolQuota
		err   error
	}{
		"personal":        {"a@GMAIL.com", full, nil, known, nil},
		"over limit":      {"a@gmail.com", poolJSON{"limit": "100", "usage": "140"}, nil, PoolQuota{Total: 100, Usage: 140, LimitKnown: true}, nil},
		"unlimited":       {"a@gmail.com", poolJSON{"usage": "40"}, nil, PoolQuota{}, nil},
		"no usage":        {"a@gmail.com", poolJSON{"limit": "100"}, nil, PoolQuota{}, nil},
		"negative":        {"a@gmail.com", poolJSON{"limit": "-1", "usage": "0"}, nil, PoolQuota{}, nil},
		"malformed":       {"a@gmail.com", poolJSON{"limit": "many", "usage": "0"}, nil, PoolQuota{}, ErrPoolUnavailable},
		"custom personal": {"a@example.com", full, poolJSON{"email": "a@example.com"}, known, nil},
		"workspace":       {"a@example.com", full, poolJSON{"email": "a@example.com", "hd": "example.com"}, PoolQuota{Organization: true}, nil},
		"lookalike":       {"a@notgmail.com", full, poolJSON{"email": "a@notgmail.com", "hd": "notgmail.com"}, PoolQuota{Organization: true}, nil},
		"no email scope":  {"a@example.com", full, poolJSON{"id": "1"}, PoolQuota{}, nil},
		"info denied":     {"a@example.com", full, 401, PoolQuota{}, nil},
		"info down":       {"a@example.com", full, 503, PoolQuota{}, ErrPoolUnavailable},
		"no email":        {"", full, nil, PoolQuota{}, ErrPoolUnavailable},
	} {
		t.Run(name, func(t *testing.T) {
			ctx, c := poolMock(t, map[string]any{
				"/files/pool": poolFixture("pool", poolJSON{"parents": nil, "ownedByMe": false}),
				"/about":      poolAbout(tc.email, tc.quota), "/oauth2/v2/userinfo": tc.info,
			})
			got, err := c.PoolInspect(ctx, "pool")
			if err != tc.err || got.Quota != tc.want {
				t.Fatalf("%+v %v", got.Quota, err)
			}
		})
	}
}

func TestPoolList(t *testing.T) {
	child := poolJSON{"parents": []string{"pool"}, "mimeType": "text/plain", "size": "7", "capabilities": poolJSON{"canDownload": false}}
	with := func(patch poolJSON) poolJSON {
		f := maps.Clone(child)
		maps.Copy(f, patch)
		return f
	}
	var folder any = poolFixture("pool", nil)
	files := func(r *http.Request) (*http.Response, error) {
		q := r.URL.Query()
		if q.Get("q") != "'pool' in parents and mimeType != '"+shortcutMime+"' and trashed = false" || q.Has("includeItemsFromAllDrives") {
			t.Error(q)
		}
		switch q.Get("pageToken") {
		case "":
			body, _ := json.Marshal(poolJSON{"nextPageToken": "two", "files": []poolJSON{
				poolFixture("sub", poolJSON{"parents": []string{"pool"}}), poolFixture("doc", child),
			}})
			return driveReply(200, string(body))
		case "two":
			body, _ := json.Marshal(poolJSON{"files": []poolJSON{
				poolFixture("ok", child), poolFixture("foreign", with(poolJSON{"parents": []string{"else"}})),
				poolFixture("trash", with(poolJSON{"trashed": true})), poolFixture("link", with(poolJSON{"mimeType": shortcutMime})),
				poolFixture("drive", with(poolJSON{"driveId": "d"})), poolFixture("ownerless", with(poolJSON{"owners": nil})),
			}})
			return driveReply(200, string(body))
		case "loop":
			return driveReply(200, `{"nextPageToken":"loop"}`)
		case "partial":
			return driveReply(200, `{"incompleteSearch":true}`)
		}
		return driveReply(400, `{}`)
	}
	ctx, c := poolMock(t, map[string]any{
		"/files/pool": func(*http.Request) (*http.Response, error) {
			if status, failed := folder.(int); failed {
				return driveReply(status, `{}`)
			}
			body, _ := json.Marshal(folder)
			return driveReply(200, string(body))
		},
		"/files": files,
	})
	page, err := c.PoolList(ctx, "pool", "")
	if err != nil || page.Next != "two" || page.Partial || page.Folder.ID != "pool" || page.Folder.ParentID != "top" || len(page.Items) != 2 {
		t.Fatalf("%+v %v", page, err)
	}
	sub, doc := page.Items[0], page.Items[1]
	if !sub.Folder || sub.Size != nil || !sub.CanAddChildren || doc.Folder || doc.Size == nil || *doc.Size != 7 || doc.CanDownload || doc.ParentID != "pool" || doc.Owner.Email != "owner@gmail.com" {
		t.Fatalf("%+v %+v", sub, doc)
	}
	page, err = c.PoolList(ctx, "pool", "two")
	if err != nil || !page.Partial || len(page.Items) != 1 || page.Items[0].ID != "ok" {
		t.Fatalf("%+v %v", page, err)
	}
	if page, err = c.PoolList(ctx, "pool", "partial"); err != nil || !page.Partial {
		t.Fatalf("%+v %v", page, err)
	}
	for _, token := range []string{"loop", "expired"} {
		if _, err = c.PoolList(ctx, "pool", token); err != ErrCategoryCursor {
			t.Fatal(token, err)
		}
	}
	// A revoke between pages must be an error, never an empty page.
	folder = 404
	if page, err = c.PoolList(ctx, "pool", "two"); err != ErrMissing || len(page.Items) != 0 {
		t.Fatalf("%+v %v", page, err)
	}
}

func TestPoolDiscover(t *testing.T) {
	ctx, c := poolMock(t, map[string]any{"/files": func(r *http.Request) (*http.Response, error) {
		q := r.URL.Query()
		if q.Get("q") != "mimeType = '"+folderMime+"' and ('me' in owners or sharedWithMe) and trashed = false" {
			t.Error(q)
		}
		files := []poolJSON{poolFixture("mine", nil), poolFixture("private", poolJSON{"shared": false}), poolFixture("incoming", poolJSON{"ownedByMe": false})}
		if q.Get("pageToken") == "two" {
			files = files[1:2]
		}
		body, _ := json.Marshal(poolJSON{"files": files, "nextPageToken": map[string]string{"": "two", "two": "three"}[q.Get("pageToken")]})
		return driveReply(200, string(body))
	}})
	page, err := c.PoolDiscover(ctx, "")
	if err != nil || page.Next != "two" || page.Partial || len(page.Items) != 2 || page.Items[0].ID != "mine" || page.Items[1].ID != "incoming" {
		t.Fatalf("%+v %v", page, err)
	}
	if page, err = c.PoolDiscover(ctx, "two"); err != nil || page.Next != "three" || len(page.Items) != 0 {
		t.Fatalf("%+v %v", page, err)
	}
}

func TestPoolErrorsAreSafe(t *testing.T) {
	const secret = "secret-body"
	for name, tc := range map[string]struct {
		reply func() (*http.Response, error)
		want  error
	}{
		"transport": {func() (*http.Response, error) { return nil, errors.New(secret) }, ErrPoolUnavailable},
		"bad json":  {func() (*http.Response, error) { return driveReply(200, secret) }, ErrPoolUnavailable},
		"scope missing": {func() (*http.Response, error) {
			return driveReply(403, `{"error":{"errors":[{"reason":"insufficientPermissions"}]}}`)
		}, ErrGoogleAccountDenied},
		"rate limit": {func() (*http.Response, error) {
			return driveReply(403, `{"error":{"errors":[{"reason":"userRateLimitExceeded"}]}}`)
		}, ErrGoogleQuota},
		"revoked grant": {func() (*http.Response, error) {
			return nil, &oauth2.RetrieveError{ErrorCode: "invalid_grant", Body: []byte(secret)}
		}, ErrGoogleAccountDenied},
		"deadline": {func() (*http.Response, error) { return nil, context.DeadlineExceeded }, context.DeadlineExceeded},
	} {
		t.Run(name, func(t *testing.T) {
			ctx, c := categoryClient(t, func(*http.Request) (*http.Response, error) { return tc.reply() })
			_, inspect := c.PoolInspect(ctx, "pool")
			_, list := c.PoolList(ctx, "pool", "")
			_, discover := c.PoolDiscover(ctx, "")
			for _, err := range []error{inspect, list, discover} {
				if err != tc.want {
					t.Fatalf("got %v, want %v", err, tc.want)
				}
			}
		})
	}
	ctx, c := poolMock(t, nil)
	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := c.PoolInspect(cancelled, "pool"); err != context.Canceled {
		t.Fatal(err)
	}
}

func TestPoolRejectsCustomRoot(t *testing.T) {
	ctx, c := categoryClient(t, func(*http.Request) (*http.Response, error) {
		t.Error("request sent")
		return driveReply(500, "")
	})
	c.rootFolder = "custom"
	_, inspect := c.PoolInspect(ctx, "pool")
	_, list := c.PoolList(ctx, "pool", "")
	_, discover := c.PoolDiscover(ctx, "")
	if inspect != ErrNotSupported || list != ErrNotSupported || discover != ErrNotSupported {
		t.Fatal(inspect, list, discover)
	}
}
