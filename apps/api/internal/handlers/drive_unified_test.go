package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/repositories"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"golang.org/x/oauth2"
)

type driveResponse struct {
	Data       []DriveEntry
	CanReplace *bool
	Metadata   struct {
		Total     int
		Failed    []driveFailure `json:"failed_accounts"`
		Truncated []string       `json:"truncated_accounts"`
		Partial   bool
		Next      string `json:"next_cursor"`
		Retryable bool   `json:"retryable"`
	}
}

type searchTransport struct{}

func (searchTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.Path == "/drive/v3/files/legacy" {
		data := `{"id":"legacy","name":"file","parents":["custom"],"mimeType":"text/plain","trashed":false,"capabilities":{"canTrash":true,"canMoveItemWithinDrive":true}}`
		if r.Method == "PATCH" {
			data = "{}"
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(data))}, nil
	}
	if r.Method == "PATCH" && r.URL.Path != "/drive/v3/files/deleted" {
		return nil, fmt.Errorf("unexpected patch to %s", r.URL.Path)
	}
	reply := func(data string) (*http.Response, error) {
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(data))}, nil
	}
	q := r.URL.Query()
	if r.URL.Path == "/drive/v3/files/dest" {
		return reply(`{"id":"dest","name":"folder","parents":["custom"],"mimeType":"application/vnd.google-apps.folder","trashed":false,"capabilities":{"canAddChildren":true}}`)
	}
	if q.Get("q") == "name = 'file' and 'dest' in parents and trashed = false" {
		return reply(`{"files":[]}`)
	}
	if r.URL.Path == "/drive/v3/files/changed" {
		return reply(`{"id":"changed","mimeType":"application/vnd.google-apps.folder","trashed":false}`)
	}
	if r.URL.Path == "/drive/v3/files/custom" {
		return reply(`{"id":"custom","capabilities":{"canListChildren":true},"mimeType":"application/vnd.google-apps.folder","trashed":false}`)
	}
	if r.URL.Path == "/drive/v3/files/shortcut" {
		return reply(`{"id":"shortcut","name":"Alias","parents":["custom"],"mimeType":"application/vnd.google-apps.shortcut","shortcutDetails":{"targetId":"target"},"trashed":false}`)
	}
	if r.URL.Path == "/drive/v3/files/target" {
		return reply(`{"id":"target","parents":["custom"],"mimeType":"application/vnd.google-apps.folder","trashed":false}`)
	}
	if q.Get("q") == "'target' in parents and trashed = false" {
		return reply(`{"files":[{"id":"child","parents":["target"],"name":"child","mimeType":"application/vnd.google-apps.shortcut","shortcutDetails":{"targetMimeType":"application/vnd.google-apps.folder"}}]}`)
	}
	const trashed = `{"id":"deleted","capabilities":{"canUntrash":true},"name":"file","mimeType":"application/vnd.google-apps.shortcut","shortcutDetails":{"targetId":"target"},"trashed":true,"parents":["custom"]}`
	if r.URL.Path == "/drive/v3/files/deleted" {
		if r.Method == "PATCH" {
			return reply("{}")
		}
		return reply(trashed)
	}
	if r.URL.Path == "/drive/v3/files/inside" {
		return reply(`{"id":"inside","name":"Docs","mimeType":"application/vnd.google-apps.folder","parents":["custom"]}`)
	}
	if r.URL.Path == "/drive/v3/files/outside" {
		return reply(`{"id":"outside","name":"Other","mimeType":"application/vnd.google-apps.folder"}`)
	}
	switch q.Get("q") {
	case "mimeType != 'application/vnd.google-apps.folder' and trashed = false":
		if r.Method != "GET" || r.URL.Path != "/drive/v3/files" || q.Has("alt") {
			return nil, fmt.Errorf("unexpected media request")
		}
		if q.Get("pageToken") == "more" {
			return reply(`{"files":[{"id":"second","name":"Twin.jpg","mimeType":"application/vnd.google-apps.presentation","parents":["inside"]}]}`)
		}
		return reply(`{"nextPageToken":"more","files":[
 {"id":"first","name":"Twin.jpg","mimeType":"application/vnd.google-apps.presentation","parents":["inside"]},
 {"id":"leak","name":"Twin.pdf","parents":["outside"]},
 {"id":"alias","name":"Twin.pdf","parents":["custom"],"mimeType":"application/vnd.google-apps.shortcut","shortcutDetails":{"targetMimeType":"application/vnd.google-apps.folder"}}
 ]}`)
	case "trashed = true":
		return reply(`{"files":[` + trashed + `]}`)
	case "name = 'file' and 'custom' in parents and trashed = false":
		return reply(`{"files":[]}`)
	}
	if q.Get("q") != "name contains 'Report' and trashed = false" {
		return nil, fmt.Errorf("unexpected query %s", q)
	}
	data := `{"nextPageToken":"token+/","files":[{"id":"g1","name":"Report","parents":["custom"]}]}`
	if q.Get("pageToken") == "token+/" {
		data = `{"files":[{"id":"g2","name":"Report2","parents":["custom"]}]}`
	}
	return reply(data)
}

func TestUnifiedDrive(t *testing.T) {
	root := t.TempDir()
	t.Setenv("LOCAL_STORAGE_ROOT", root)
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := db.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	uid, org, ws := uuid.New(), uuid.New(), uuid.New()
	exec(`CREATE TABLE workspaces(id TEXT,organization_id TEXT,name TEXT,slug TEXT,description TEXT,created_by TEXT,deleted_at TIMESTAMP,created_at TIMESTAMP,updated_at TIMESTAMP);
 CREATE TABLE organization_members(id TEXT,organization_id TEXT,user_id TEXT,role TEXT,created_at TIMESTAMP,updated_at TIMESTAMP);
 CREATE TABLE providers(id TEXT,slug TEXT,protocol TEXT,is_active BOOLEAN,deleted_at TIMESTAMP);
 CREATE TABLE storage_accounts(id TEXT,workspace_id TEXT,provider_id TEXT,status TEXT,deleted_at TIMESTAMP,display_name TEXT,account_email TEXT,settings TEXT);
 INSERT INTO providers VALUES ('a','local','local',TRUE,NULL),('b','google_drive','oauth2_cloud',TRUE,NULL),('c','retired','local',FALSE,NULL);`)
	exec("INSERT INTO workspaces VALUES(?,?,'test','test',NULL,?,NULL,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", ws, org, uid)
	exec("INSERT INTO organization_members VALUES(?,?,?,'member',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", uuid.New(), org, uid)
	add := func(workspace uuid.UUID, provider string) string {
		id := uuid.NewString()
		exec(`INSERT INTO storage_accounts VALUES(?,?,?,'active',NULL,?,NULL,'{"root_folder_id":"custom"}')`, id, workspace, provider, id)
		return id
	}
	a, b, bad, foreign, off := add(ws, "a"), add(ws, "a"), add(ws, "b"), add(uuid.New(), "b"), add(ws, "c")
	write := func(key string) {
		p := filepath.Join(root, key)
		if err := os.MkdirAll(filepath.Dir(p), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("old"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(a + "/same")
	write(b + "/same")
	write(a + "/docs/rEPort.txt")
	write(a + "/ReportDir/other")
	application := &app.Application{DB: db}
	application.Repositories = repositories.New(application.Config.App, db, nil)
	application.Connectors = &connectors.Registry{GoogleClientID: "test", GoogleClientSecret: "test", Credentials: func(ctx context.Context, id uuid.UUID) ([]byte, error) {
		switch id.String() {
		case a, b:
			return []byte(fmt.Sprintf(`{"subfolder":"%s"}`, id)), nil
		case bad:
			return nil, fmt.Errorf("private: %w", connectors.ErrGoogleQuota)
		case foreign, off:
			t.Errorf("inaccessible account %v", id)
		}
		return []byte(`{"access_token":"test","refresh_token":"test"}`), nil
	}}
	h := s3GatewayHandler{app: application}
	api := fiber.New(fiber.Config{ErrorHandler: func(c fiber.Ctx, err error) error { status, _ := apperr.From(err); return c.SendStatus(status) }})
	googleClient := &http.Client{Transport: searchTransport{}}
	api.Use(func(c fiber.Ctx) error {
		lib.ContextSetUID(c, uid)
		c.SetContext(context.WithValue(c.Context(), oauth2.HTTPClient, googleClient))
		return c.Next()
	})
	api.Get("/:wsId", h.Drive)
	api.Get("/:wsId/search", h.DriveSearch)
	api.Get("/:wsId/categories", h.DriveCategories)
	api.Get("/:wsId/:accountId/files/children", h.Files701)
	api.Post("/:wsId/:accountId/files/change", h.Files701)
	checkFiles701 := func(account, action string, want int) {
		t.Helper()
		endpoint := "/" + ws.String() + "/" + account + "/files/"
		req := httptest.NewRequest("GET", endpoint+"children?id=deleted&prefix=file", nil)
		if action != "" {
			req = httptest.NewRequest("POST", endpoint+"change", strings.NewReader(fmt.Sprintf(`{"action":%q,"key":"file","id":"deleted","confirm":"deleted"}`, action)))
			req.Header.Set("Content-Type", "application/json")
		}
		res, err := api.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode != want {
			t.Fatalf("files701 %s got %v want %v", action, res.StatusCode, want)
		}
	}
	api.Get("/:wsId/:accountId/download", h.DriveAction("download"))
	api.Patch("/:wsId/:accountId/move", h.DriveAction("move"))
	api.Delete("/:wsId/:accountId/trash", h.DriveAction("trash"))
	api.Patch("/:wsId/:accountId/restore", h.DriveAction("restore"))
	api.Put("/:wsId/:accountId/upload", h.DriveAction("upload"))
	call := func(method, endpoint string, want int) driveResponse {
		t.Helper()
		res, err := api.Test(httptest.NewRequest(method, "/"+ws.String()+endpoint, strings.NewReader("new")))
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		raw, _ := io.ReadAll(res.Body)
		if res.StatusCode != want || strings.Contains(string(raw), "private") {
			t.Fatalf("%s: %d %s", endpoint, res.StatusCode, raw)
		}
		if want == 200 && strings.HasPrefix(endpoint, "/search") && !strings.Contains(string(raw), `"prefix":""`) && strings.Contains(endpoint, "Report") {
			t.Fatal("missing explicit root prefix", string(raw))
		}
		if want == 200 && strings.HasPrefix(endpoint, "/categories") && strings.Contains(string(raw), `"name":`) && (!strings.Contains(string(raw), `"category":`) || !strings.Contains(string(raw), `"prefix":`)) {
			t.Fatal(string(raw))
		}
		var response driveResponse
		if want == 200 || want == 409 {
			if err := json.Unmarshal(raw, &response); err != nil {
				t.Fatal(err)
			}
		}
		return response
	}
	list := call("GET", "", 200)
	if len(list.Data) != 4 || list.Data[2].Name != "same" || list.Data[3].Name != "same" || list.Data[2].AccountID == list.Data[3].AccountID || len(list.Metadata.Failed) != 1 || list.Metadata.Failed[0].Reason != "quota" || list.Metadata.Truncated == nil {
		t.Fatal(list)
	}
	if got := call("GET", "?accounts="+foreign+","+b, 200); len(got.Data) != 1 || got.Data[0].AccountID != b || got.Metadata.Failed == nil {
		t.Fatal(got)
	}
	if got := call("GET", "?providers=google_drive", 200); got.Data == nil || len(got.Data) != 0 || len(got.Metadata.Failed) != 1 {
		t.Fatal(got)
	}
	call("GET", "?prefix=docs", 400)
	call("GET", "?account="+bad, 429)
	call("GET", "/search?term=a", 400)
	call("GET", "/search?term="+strings.Repeat("x", 201), 400)
	call("GET", "/search?term=ab&cursor=bad", 400)
	google := add(ws, "b")
	t.Run("GoogleReadPath", func(t *testing.T) {
		testGoogleDownload(t, api, googleClient, ws.String(), google, foreign, exec)
	})
	browse := "?view=browse&term=shortcut&account="
	if got := call("GET", browse+google, 200); len(got.Data) != 1 || !got.Data[0].ReadOnly || !got.Data[0].Shortcut || got.Data[0].Type != "folder" {
		t.Fatal(got)
	}
	exec(`UPDATE storage_accounts SET settings='{"root_folder_id":"changed"}' WHERE id=?`, google)
	call("GET", browse+google, 403)
	exec(`UPDATE storage_accounts SET settings='{"root_folder_id":"custom"}' WHERE id=?`, google)
	for _, account := range []string{foreign, off, a} {
		call("GET", browse+account, 404)
	}
	exec("UPDATE organization_members SET user_id='outsider'")
	call("GET", browse+google, 403)
	call("GET", "/categories?category=gallery", 403)
	exec("UPDATE organization_members SET user_id=?", uid)
	search := call("GET", "/search?term=%20Report%20", 200)
	if len(search.Data) != 2 || search.Data[0].Prefix != "docs/" || search.Data[0].Name != "rEPort.txt" || len(search.Metadata.Failed) != 1 || !search.Metadata.Partial {
		t.Fatal(search)
	}
	tokens, err := decodeDriveCursor(search.Metadata.Next)
	if err != nil || tokens[google] != "token+/" || len(tokens) != 1 {
		t.Fatal(tokens, err)
	}
	tokens[foreign] = "forged"
	tokens[a] = "ignored"
	next := call("GET", "/search?term=Report&cursor="+encodeDriveCursor(tokens), 200)
	if len(next.Data) != 1 || next.Data[0].ID != "g2" || next.Metadata.Next != "" || next.Metadata.Partial {
		t.Fatal(next)
	}
	if got := call("GET", "?view=trash&account="+google, 200); len(got.Data) != 1 || got.Data[0].ID != "deleted" || !got.Data[0].Shortcut || !got.Data[0].ReadOnly {
		t.Fatal(got)
	}
	call("GET", "?view=trash&account="+foreign, 404)
	checkFiles701(google, "", 404)
	checkFiles701(google, "restore", 403)
	checkFiles701(google, "delete", 403)
	call("PATCH", "/"+google+"/restore?key=file&id=deleted", 403)
	call("PUT", "/"+a+"/upload?key=same&replace=true", 403)
	exec("UPDATE organization_members SET role='admin'")
	call("PATCH", "/"+google+"/restore?key=file&id=deleted&read_path=shortcut", 403)
	call("PATCH", "/"+google+"/restore?key=x", 400)
	call("PATCH", "/"+foreign+"/restore?key=file&id=deleted", 404)
	call("PATCH", "/"+google+"/restore?key=file&id=target", 404)
	checkFiles701(google, "delete", 403)
	for method, suffix := range map[string]string{"PATCH": "move?destination=folder&folder_id=dest&key=file", "DELETE": "trash?key=file"} {
		endpoint := "/" + google + "/" + suffix
		call(method, endpoint, 400)
		call(method, endpoint+"&id=legacy", 403)
		call(method, endpoint+"&id=legacy&confirm=wrong", 403)
		call(method, endpoint+"&id=legacy&confirm=legacy&parent_id=wrong", 404)
		call(method, endpoint+"&id=legacy&confirm=legacy", 204)
	}
	checkFiles701(google, "restore", 200)
	checkFiles701(foreign, "restore", 404)
	checkFiles701(off, "restore", 404)
	checkFiles701(a, "restore", 404)
	call("PATCH", "/"+google+"/restore?key=file&id=deleted", 204)
	call("PUT", "/"+foreign+"/upload?key=same", 404)
	call("PUT", "/"+off+"/upload?key=same", 404)
	upload := "/" + a + "/upload?key="
	call("PUT", upload+"../same", 400)
	call("PUT", upload+"absent/item", 404)
	call("PUT", upload+"same/item", 404)
	call("PUT", upload+"same&keepBoth=true&replace=true", 400)
	for key, want := range map[string]bool{"same": true, "docs": false, "docs&replace=true": false} {
		got := call("PUT", upload+key, 409)
		if got.CanReplace == nil || *got.CanReplace != want {
			t.Fatal(key, got)
		}
	}
	call("PUT", upload+"missing&replace=true", 404)
	call("PUT", upload+"same&keepBoth=true", 200)
	check := func(key, want string) {
		data, err := os.ReadFile(filepath.Join(root, key))
		if err != nil || string(data) != want {
			t.Fatal(key, string(data), err)
		}
	}
	check(a+"/same", "old")
	check(a+"/same (1)", "new")
	call("PUT", upload+"same&replace=true", 204)
	check(a+"/same", "new")
	check(b+"/same", "old")
	for i := range 205 {
		write(fmt.Sprintf("%s/match%03d", b, i))
	}
	merged := call("GET", "?accounts="+b, 200)
	if len(merged.Data) != 200 || len(merged.Metadata.Truncated) != 1 || merged.Metadata.Truncated[0] != b {
		t.Fatal(merged.Metadata)
	}
	scoped := call("GET", "?account="+b+"&offset=200&limit=200&providers=other", 200)
	if len(scoped.Data) != 6 || scoped.Metadata.Total != 206 || len(scoped.Metadata.Truncated) != 0 {
		t.Fatal(scoped.Metadata)
	}
	capped := call("GET", "/search?term=MATCH&account="+b, 200)
	if len(capped.Data) != 200 || !capped.Metadata.Partial {
		t.Fatal(capped.Metadata)
	}
	t.Run("eight nested Local matches", func(t *testing.T) {
		for i := range 8 {
			write(fmt.Sprintf("%s/dir%d/inner/needle.txt", a, i))
		}
		found := call("GET", "/search?term=Needle&account="+a, 200)
		if len(found.Data) != 8 || found.Metadata.Partial {
			t.Fatal(found)
		}
		paths := map[string]bool{}
		for _, e := range found.Data {
			paths[e.Prefix+e.Name] = true
		}
		for i := range 8 {
			if !paths[fmt.Sprintf("dir%d/inner/needle.txt", i)] {
				t.Fatal(paths)
			}
		}
	})
	t.Run("Categories", func(t *testing.T) {
		call("GET", "/categories", 400)
		call("GET", "/categories?category=fake", 400)
		call("GET", "/categories?category=image&cursor=bad", 400)
		docs := call("GET", "/categories?category=documents&providers=google_drive&q=wIn", 200)
		if len(docs.Data) != 2 || docs.Data[0].ID != "first" || docs.Data[1].ID != "second" || docs.Data[0].ParentID != "inside" || docs.Data[1].Prefix != "Docs/" || !docs.Metadata.Partial || len(docs.Metadata.Failed) != 1 || docs.Metadata.Failed[0].Reason != "quota" {
			t.Fatal(docs)
		}
		write(a + "/dir7/inner/same.JPG")
		write(b + "/same.JPG")
		if err := os.Symlink(filepath.Join(root, b), filepath.Join(root, a, "link")); err != nil {
			t.Fatal(err)
		}
		query := "/categories?category=gallery&providers=local&accounts=" + a + "," + b + "," + foreign + "," + off
		seen := map[string]string{}
		for cursor, i := "", 0; ; i++ {
			if i > 9 {
				t.Fatal("cursor loop")
			}
			got := call("GET", query+"&cursor="+cursor, 200)
			if got.Metadata.Partial {
				t.Fatal(got)
			}
			for _, e := range got.Data {
				if _, ok := seen[e.AccountID]; ok {
					t.Fatal("duplicate", e)
				}
				seen[e.AccountID] = e.Prefix + e.Name
			}
			cursor = got.Metadata.Next
			if cursor == "" {
				break
			}
		}
		if seen[a] != "dir7/inner/same.JPG" || seen[b] != "same.JPG" || len(seen) != 2 {
			t.Fatal(seen)
		}
		query = "/categories?category=other&accounts=" + b + "&q=mAtCh"
		first := call("GET", query, 200)
		if len(first.Data) != 100 || first.Metadata.Next == "" {
			t.Fatal(first.Metadata)
		}
		resume := query + "&cursor=" + first.Metadata.Next
		call("GET", resume+"x", 400)
		call("GET", strings.Replace(resume, "other", "image", 1), 400)
		call("GET", strings.Replace(resume, b, a, 1), 400)
		exec("UPDATE storage_accounts SET status='inactive' WHERE id=?", b)
		call("GET", resume, 400)
		exec("UPDATE storage_accounts SET status='active' WHERE id=?", b)
		owner := categoryOwner{uid, ws}
		if !h.categories.reserve(owner) || !h.categories.reserve(owner) {
			t.Fatal("reserve")
		}
		paused := call("GET", resume, 200)
		h.categories.release(owner)
		h.categories.release(owner)
		if !paused.Metadata.Retryable || paused.Metadata.Next == "" || len(paused.Data) != 0 {
			t.Fatal(paused.Metadata)
		}
		second := call("GET", query+"&cursor="+paused.Metadata.Next, 200)
		last := call("GET", query+"&cursor="+second.Metadata.Next, 200)
		if len(second.Data) != 100 || len(last.Data) != 5 || last.Metadata.Next != "" || second.Data[0].Name != "match100" || last.Data[4].Name != "match204" {
			t.Fatal(second.Metadata, last.Metadata)
		}
		exec(`UPDATE storage_accounts SET settings='{}' WHERE id=?`, b)
		call("GET", resume, 400)
		exec(`UPDATE storage_accounts SET settings='{"root_folder_id":"custom"}' WHERE id=?`, b)
		empty := call("GET", "/categories?category=video&accounts="+a, 200)
		if len(empty.Data) != 0 || empty.Metadata.Next == "" || empty.Metadata.Partial {
			t.Fatal(empty)
		}
		// Swap a pending directory for a link after the first page.
		write(b + "/outside.mp4")
		write(a + "/dir7/inside.mp4")
		pending := filepath.Join(root, a, "dir4")
		if err := os.Rename(pending, pending+"-old"); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(filepath.Join(root, b), pending); err != nil {
			t.Fatal(err)
		}
		denied := call("GET", "/categories?category=video&accounts="+a+"&cursor="+empty.Metadata.Next, 200)
		if !denied.Metadata.Partial || len(denied.Metadata.Failed) != 1 || denied.Metadata.Failed[0].Reason != "denied" || len(denied.Data) != 1 || denied.Data[0].Name != "inside.mp4" {
			t.Fatal(denied)
		}
	})
}

func TestDriveFailureReason(t *testing.T) {
	for err, want := range map[error]string{context.DeadlineExceeded: "timeout", connectors.ErrDenied: "denied", os.ErrPermission: "denied", connectors.ErrGoogleQuota: "quota", io.EOF: "unavailable"} {
		if got := failReason(fmt.Errorf("wrapped: %w", err)); got != want {
			t.Error(err, got)
		}
	}
}

func TestUnifiedDriveDeadline(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		release := make(chan struct{})
		defer close(release)
		h := s3GatewayHandler{app: &app.Application{Connectors: &connectors.Registry{
			Credentials: func(context.Context, uuid.UUID) ([]byte, error) {
				// Simulate an SDK call that does not honor cancellation.
				<-release
				return nil, io.EOF
			},
		}}}
		start := time.Now()
		result := h.collectDrive(t.Context(), []accountWithProvider{{}}, 4, nil)
		if time.Since(start) != 15*time.Second || len(result.failed) != 1 || result.failed[0].Reason != "timeout" {
			t.Fatal(time.Since(start), result)
		}
	})
}

func TestUnifiedSearchPageBudget(t *testing.T) {
	calls := 0
	conn := recentSource{list: func(prefix, token string) connectors.ListPage {
		calls++
		return connectors.ListPage{IsTruncated: true, NextContinuationToken: fmt.Sprint(calls), Objects: []connectors.Object{{Key: "test/"}, {Key: "test/other"}, {Key: "nested/test"}}}
	}}
	r, err := searchObjects(t.Context(), accountWithProvider{}, conn, "test", new(driveProgress))
	if err != nil || calls != recentPageLimit || !r.partial || len(r.entries) != calls || r.entries[0].Prefix != "nested/" {
		t.Fatal(r, calls, err)
	}
}

func TestUnifiedSearchDirectoryBudget(t *testing.T) {
	for _, count := range []int{searchDirectoryLimit - 1, searchDirectoryLimit} {
		calls := 0
		conn := recentSource{list: func(prefix, token string) connectors.ListPage {
			calls++
			if prefix == "" {
				var page connectors.ListPage
				for i := range count {
					page.CommonPrefixes = append(page.CommonPrefixes, fmt.Sprintf("dir%d/", i))
				}
				return page
			}
			if prefix == "dir0/" {
				return connectors.ListPage{Objects: []connectors.Object{{Key: prefix + "match"}}}
			}
			return connectors.ListPage{}
		}}
		r, err := searchObjects(t.Context(), accountWithProvider{}, conn, "match", new(driveProgress))
		if err != nil || calls != searchDirectoryLimit || len(r.entries) != 1 || r.partial != (count == searchDirectoryLimit) {
			t.Fatal(calls, r, err)
		}
	}
}

func TestUnifiedSearchPagesPerDirectory(t *testing.T) {
	calls := 0
	conn := recentSource{list: func(prefix, token string) connectors.ListPage {
		if prefix == "" {
			return connectors.ListPage{CommonPrefixes: []string{"a/", "b/"}}
		}
		calls++
		return connectors.ListPage{IsTruncated: true, NextContinuationToken: fmt.Sprint(calls), Objects: []connectors.Object{{Key: prefix + "match" + token}}}
	}}
	r, err := searchObjects(t.Context(), accountWithProvider{}, conn, "match", new(driveProgress))
	if err != nil || calls != recentPageLimit*2 || len(r.entries) != calls || !r.partial || r.entries[calls-1].Prefix != "b/" {
		t.Fatal(r, calls, err)
	}
}

func TestUnifiedSearchTimeout(t *testing.T) {
	root := t.TempDir()
	t.Setenv("LOCAL_STORAGE_ROOT", root)
	if err := os.Mkdir(filepath.Join(root, "sample"), 0700); err != nil {
		t.Fatal(err)
	}
	synctest.Test(t, func(t *testing.T) {
		release := make(chan struct{})
		defer close(release)
		h := s3GatewayHandler{app: &app.Application{Connectors: &connectors.Registry{Credentials: func(context.Context, uuid.UUID) ([]byte, error) { return []byte(`{"subfolder":"sample"}`), nil }}}}
		var account accountWithProvider
		account.Provider.Protocol = "local"
		result := h.collectDrive(t.Context(), []accountWithProvider{account}, 4, func(ctx context.Context, a accountWithProvider, _ connectors.Connector, progress *driveProgress) (driveResult, error) {
			conn := recentSource{list: func(prefix, token string) connectors.ListPage {
				if prefix != "" {
					<-release
					return connectors.ListPage{Objects: []connectors.Object{{Key: "slow/late-match"}}}
				}
				return connectors.ListPage{CommonPrefixes: []string{"slow/"}, Objects: []connectors.Object{{Key: "match"}}}
			}}
			return searchObjects(ctx, a, conn, "match", progress)
		})
		if len(result.entries) != 1 || result.entries[0].Name != "match" || len(result.truncated) != 1 || len(result.failed) != 0 {
			t.Fatal(result)
		}
	})
}
