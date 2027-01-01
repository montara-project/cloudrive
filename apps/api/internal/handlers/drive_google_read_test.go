package handlers

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v3"
)

// The connected Google account can fetch all of these fixtures by ID. The
// workspace member must only get media reachable within its configured scope.
type googleDownloadTransport struct {
	requests int
	revoked  bool
	media    int
}

func (g *googleDownloadTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	g.requests++
	reply := func(status int, body string) (*http.Response, error) {
		return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body))}, nil
	}
	id := strings.TrimPrefix(r.URL.Path, "/drive/v3/files/")
	if r.Method != "GET" {
		return nil, fmt.Errorf("unexpected mutation")
	}
	if r.URL.Query().Get("alt") == "media" {
		g.media++
		return reply(200, "sample")
	}
	switch id {
	case "root":
		return reply(200, `{"id":"custom"}`)
	case "folder":
		return reply(200, `{"id":"folder","parents":["custom"],"mimeType":"application/vnd.google-apps.folder","trashed":false}`)
	case "custom", "incoming":
		shared := ""
		if id == "incoming" {
			shared = `,"sharedWithMeTime":"2026-01-01T00:00:00Z"`
		}
		return reply(200, fmt.Sprintf(`{"id":%q,"mimeType":"application/vnd.google-apps.folder","trashed":false%s}`, id, shared))
	}
	if target, ok := strings.CutPrefix(id, "link_"); ok {
		return reply(200, fmt.Sprintf(`{"id":%q,"mimeType":"application/vnd.google-apps.shortcut","parents":["custom"],"shortcutDetails":{"targetId":%q},"trashed":false}`, id, target))
	}
	var extra string
	switch id {
	case "inside":
		if g.revoked {
			return reply(403, "")
		}
		extra = `,"parents":["custom"]`
	case "nested":
		extra = `,"parents":["folder"]`
	case "external":
	case "teamFile":
		extra = `,"driveId":"team","parents":["teamFolder"]`
	case "teamRestricted":
		extra = `,"driveId":"team","parents":["teamFolder"],"capabilities":{"canDownload":false}`
	case "multiple":
		extra = `,"parents":["custom","other"]`
	case "sharedMultiple":
		extra = `,"parents":["incoming","other"],"sharedWithMeTime":"2026-01-01T00:00:00Z"`
	case "sharedChild":
		extra = `,"parents":["incoming"]`
	case "restricted":
		extra = `,"parents":["custom"],"capabilities":{"canDownload":false}`
	default:
		return reply(404, "")
	}
	return reply(200, fmt.Sprintf(`{"id":%q,"name":"sample.txt","mimeType":"text/plain","size":"6","trashed":false%s}`, id, extra))
}

func testGoogleDownload(t *testing.T, api *fiber.App, client *http.Client, ws, account, foreign string, exec func(string, ...any)) {
	old := client.Transport
	mock := &googleDownloadTransport{}
	client.Transport = mock
	defer func() { client.Transport = old }()
	check := func(acct, path, id string, want int) {
		t.Helper()
		before := mock.media
		endpoint := "/" + ws + "/" + acct + "/download?key=sample.txt&read_path=" + path + "&id=" + id
		res, err := api.Test(httptest.NewRequest("GET", endpoint, nil))
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		raw, err := io.ReadAll(res.Body)
		if err != nil {
			t.Fatal(err)
		}
		if res.StatusCode != want {
			t.Errorf("%s got %d want %d", path, res.StatusCode, want)
		}
		if want == 200 {
			if string(raw) != "sample" || mock.media != before+1 || !strings.Contains(res.Header.Get("Cache-Control"), "no-store") {
				t.Errorf("%s invalid download", path)
			}
		} else if mock.media != before || strings.Contains(string(raw), "sample") {
			t.Errorf("%s reached media despite denied scope", path)
		}
	}
	// Even a connected account with write access cannot grant a member
	// permission to change files. Reject the request before contacting Google.
	for method, action := range map[string]string{"PATCH": "restore", "PUT": "upload"} {
		endpoint := "/" + ws + "/" + account + "/" + action + "?key=sample.txt&id=inside"
		res, err := api.Test(httptest.NewRequest(method, endpoint, strings.NewReader("new")))
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != http.StatusForbidden || mock.requests != 0 {
			t.Fatalf("member %s returned %d, Google requests %d", action, res.StatusCode, mock.requests)
		}
	}
	check(account, "link_inside", "inside", 200)
	check(account, "link_folder.nested", "nested", 200)
	check(account, "link_nested", "nested", 200)
	check(account, "link_folder.inside", "inside", 403)
	exec("UPDATE storage_accounts SET status='inactive' WHERE id=?", account)
	check(account, "link_inside", "inside", 404)
	exec("UPDATE storage_accounts SET status='active' WHERE id=?", account)
	mock.revoked = true
	check(account, "link_inside", "inside", 403)
	mock.revoked = false
	check(foreign, "link_inside", "inside", 404)
	check(account, "link_inside", "external", 404)
	check(account, "link_inside", "", 404)
	check(account, "link_restricted", "restricted", 403)
	check(account, "link_missing", "missing", 404)
	check(account, "link_external", "external", 403)
	check(account, "link_sharedChild", "sharedChild", 403)
	check(account, "link_multiple", "multiple", 403)
	// A configured folder still excludes every shared drive.
	check(account, "teamFile", "teamFile", 403)

	exec(`UPDATE storage_accounts SET settings='{}' WHERE id=?`, account)
	defer exec(`UPDATE storage_accounts SET settings='{"root_folder_id":"custom"}' WHERE id=?`, account)
	check(account, "incoming.sharedChild", "sharedChild", 200)
	check(account, "link_sharedChild", "sharedChild", 200)
	check(account, "link_incoming.sharedChild", "sharedChild", 200)
	check(account, "teamFile", "teamFile", 200)
	check(account, "teamRestricted", "teamRestricted", 403)
	check(foreign, "teamFile", "teamFile", 404)
	check(account, "external", "external", 403)
	check(account, "link_external", "external", 403)
	check(account, "link_multiple", "multiple", 403)
	check(account, "incoming.sharedMultiple", "sharedMultiple", 403)
	check(account, "sharedMultiple", "sharedMultiple", 403)
	check(account, "link_sharedMultiple", "sharedMultiple", 403)
}
