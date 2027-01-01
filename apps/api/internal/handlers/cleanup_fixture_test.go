package handlers

import (
	"cmp"
	"context"
	"encoding/json"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"golang.org/x/oauth2"
)

type cleanupDriveFile struct {
	owner, name, mime, parent, md5, sha, target, driveID string
	size                                                 int64
	trashed, explicit, shared, denied                    bool
	hidden                                               bool // absent from listings
	modified                                             time.Time
}

// cleanupDrive is a stateful fake of the Drive v3 endpoints cleanup uses.
type cleanupDrive struct {
	mu     sync.Mutex
	files  map[string]*cleanupDriveFile
	hook   func(method, id string) // runs before each request, unlocked
	fail   func(method, id string) int
	lose   bool // apply writes, then drop the answer
	writes []string
}

var cleanupParent = regexp.MustCompile(`^'([^']+)' in parents|'([^']+)' in parents`)

func (d *cleanupDrive) RoundTrip(r *http.Request) (*http.Response, error) {
	if err := r.Context().Err(); err != nil {
		return nil, err
	}
	user := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	id := strings.TrimPrefix(strings.TrimPrefix(r.URL.Path, "/drive/v3/files"), "/")
	if d.hook != nil {
		d.hook(r.Method, id)
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	reply := func(status int, v any) (*http.Response, error) {
		raw, _ := json.Marshal(v)
		return &http.Response{StatusCode: status, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(string(raw))), Request: r}, nil
	}
	if d.fail != nil {
		if status := d.fail(r.Method, id); status != 0 {
			return reply(status, map[string]any{})
		}
	}
	view := func(id string) map[string]any {
		f := d.files[id]
		out := map[string]any{"id": id, "name": f.name, "mimeType": f.mime, "quotaBytesUsed": jsonInt(f.size), "createdTime": "2020-01-01T00:00:00Z", "modifiedTime": f.modified.Format(time.RFC3339Nano),
			"ownedByMe": f.owner == user, "shared": f.shared, "trashed": d.inTrash(id), "explicitlyTrashed": f.explicit, "driveId": f.driveID, "shortcutDetails": map[string]any{"targetId": f.target},
			"capabilities": map[string]any{"canTrash": !f.denied, "canUntrash": !f.denied, "canDelete": !f.denied, "canListChildren": !f.denied}}
		if f.parent != "" {
			out["parents"] = []string{f.parent}
		}
		if f.md5 != "" {
			out["md5Checksum"], out["sha256Checksum"], out["size"] = f.md5, cmp.Or(f.sha, "sha-"+f.md5), jsonInt(f.size)
		}
		return out
	}
	if id == "" {
		q := r.URL.Query().Get("q")
		var match []string
		for _, k := range slices.Sorted(maps.Keys(d.files)) {
			f := d.files[k]
			if f.hidden || strings.Contains(q, "trashed = false") && d.inTrash(k) {
				continue
			}
			if m := cleanupParent.FindStringSubmatch(q); m != nil {
				if f.parent != m[1]+m[2] || strings.Contains(q, "name = ") && (!strings.Contains(q, "'"+f.name+"'") || d.inTrash(k)) {
					continue
				}
			} else if f.owner != user {
				continue
			}
			match = append(match, k)
		}
		// Small pages force continuation.
		start := r.URL.Query().Get("pageToken")
		out := map[string]any{}
		files := []any{}
		for _, k := range match {
			if k <= start {
				continue
			}
			if len(files) == 3 {
				out["nextPageToken"] = files[2].(map[string]any)["id"]
				break
			}
			files = append(files, view(k))
		}
		out["files"] = files
		return reply(200, out)
	}
	if id == "root" {
		return reply(200, map[string]any{"id": "root-" + user})
	}
	f := d.files[id]
	if f == nil || f.owner != user && !f.shared {
		return reply(404, map[string]any{})
	}
	switch r.Method {
	case http.MethodDelete:
		d.writes = append(d.writes, "delete "+id)
		delete(d.files, id)
	case http.MethodPatch:
		var patch struct{ Trashed *bool }
		if json.NewDecoder(r.Body).Decode(&patch) != nil || patch.Trashed == nil {
			return reply(400, map[string]any{})
		}
		d.writes = append(d.writes, map[bool]string{true: "trash ", false: "restore "}[*patch.Trashed]+id)
		f.trashed, f.explicit = *patch.Trashed, *patch.Trashed
	default:
		return reply(200, view(id))
	}
	if d.lose {
		return nil, io.ErrUnexpectedEOF
	}
	return reply(200, map[string]any{"id": id})
}

func (d *cleanupDrive) inTrash(id string) bool {
	for range 20 {
		f := d.files[id]
		if f == nil {
			return false
		}
		if f.trashed {
			return true
		}
		id = f.parent
	}
	return false
}

func (d *cleanupDrive) wrote() string {
	d.mu.Lock()
	defer d.mu.Unlock()
	out := strings.Join(d.writes, ",")
	d.writes = nil
	return out
}

type cleanupFixture struct {
	*scaleFixture
	drive    *cleanupDrive
	one, two uuid.UUID
}

func setupCleanup(t *testing.T) *cleanupFixture {
	f := &cleanupFixture{scaleFixture: setupScale(t)}
	f.app.DB = f.db
	f.exec("UPDATE organization_members SET role='owner' WHERE organization_id=$1", f.org)
	old, now := time.Now().AddDate(-3, 0, 0).UTC(), time.Now().UTC()
	const folder, link = cleanupFolderMime, cleanupShortcutMime
	f.drive = &cleanupDrive{files: map[string]*cleanupDriveFile{
		"big":      {owner: "one", name: "big.iso", mime: "app/iso", parent: "docs", md5: "m-big", size: 500 << 20, modified: old},
		"copyA":    {owner: "one", name: "a.txt", mime: "text/plain", parent: "root-one", md5: "m-same", size: 1000, modified: now},
		"copyB":    {owner: "one", name: "renamed.txt", mime: "text/plain", parent: "docs", md5: "m-same", size: 1000, modified: now},
		"copyC":    {owner: "two", name: "c.txt", mime: "text/plain", parent: "root-two", md5: "m-same", size: 1000, modified: now, shared: true},
		"sameName": {owner: "two", name: "a.txt", mime: "text/plain", parent: "root-two", md5: "m-other", size: 1000, modified: now},
		"docs":     {owner: "one", name: "Docs", mime: folder, parent: "root-one", modified: now},
		"sub":      {owner: "one", name: "Sub", mime: folder, parent: "docs", modified: now},
		"foreign":  {owner: "two", name: "theirs.txt", mime: "text/plain", parent: "sub", md5: "m-f", size: 7, modified: now, shared: true},
		"void":     {owner: "one", name: "Void", mime: folder, parent: "docs", modified: now},
		"orphan":   {owner: "one", name: "lost.txt", mime: "text/plain", md5: "m-o", size: 50, modified: now},
		"dead":     {owner: "one", name: "dead", mime: link, parent: "docs", target: "nowhere", modified: now},
		"alive":    {owner: "one", name: "alive", mime: link, parent: "docs", target: "foreign", modified: now},
		"bin":      {owner: "one", name: "bin.txt", mime: "text/plain", parent: "root-one", md5: "m-t", size: 300, modified: now, trashed: true, explicit: true},
		"bindir":   {owner: "one", name: "OldDir", mime: folder, parent: "root-one", modified: now, trashed: true, explicit: true},
		"inbin":    {owner: "one", name: "in.txt", mime: "text/plain", parent: "bindir", md5: "m-i", size: 40, modified: now},
	}}
	f.app.Connectors = &connectors.Registry{Version: f.app.AccountsVersion, GoogleClientID: "test", GoogleClientSecret: "test", Credentials: func(_ context.Context, id uuid.UUID) ([]byte, error) {
		user := "one"
		if id == f.two {
			user = "two"
		}
		return []byte(`{"access_token":"` + user + `","refresh_token":"x"}`), nil
	}}
	f.ctx = context.WithValue(context.Background(), oauth2.HTTPClient, &http.Client{Transport: f.drive})
	add := func(name string) uuid.UUID {
		id := uuid.New()
		f.exec(`INSERT INTO storage_accounts(id,organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,status) SELECT $1,$2,$3,id,$4,$5,$6,'active' FROM providers WHERE slug='google_drive'`, id, f.org, f.ws, f.uid, name, id.String())
		t.Cleanup(func() { f.exec("DELETE FROM storage_accounts WHERE id=$1", id) })
		return id
	}
	f.one, f.two = add("one"), add("two")
	h := &s3GatewayHandler{app: f.app}
	h.RegisterCleanup(f.api, func(c fiber.Ctx) error { return c.Next() })
	return f
}

func (f *cleanupFixture) call(method, path string, body any, status int, data any) map[string]any {
	f.t.Helper()
	raw, _ := json.Marshal(body)
	req := httptest.NewRequest(method, "/workspaces/"+f.ws.String()+"/manager/cleanup"+path, strings.NewReader(string(raw)))
	req.Header.Set("Content-Type", "application/json")
	res, err := f.api.Test(req, fiber.TestConfig{Timeout: 60 * time.Second})
	if err != nil {
		f.t.Fatal(err)
	}
	defer res.Body.Close()
	out, _ := io.ReadAll(res.Body)
	if res.StatusCode != status {
		f.t.Fatalf("%s %s: got %d want %d: %s", method, path, res.StatusCode, status, out)
	}
	var envelope struct {
		Data     json.RawMessage
		Metadata map[string]any
	}
	if err := json.Unmarshal(out, &envelope); err != nil {
		f.t.Fatal(err)
	}
	if data != nil {
		if err := json.Unmarshal(envelope.Data, data); err != nil {
			f.t.Fatal(err, string(out))
		}
	}
	return envelope.Metadata
}

func (f *cleanupFixture) scan() {
	f.t.Helper()
	var s struct {
		Done     bool
		Accounts []cleanupScanView
	}
	f.call("POST", "/scan", fiber.Map{"start": true}, 200, &s)
	if !s.Done || len(s.Accounts) != 2 || s.Accounts[0].State != "complete" || s.Accounts[1].State != "complete" {
		f.t.Fatalf("%+v", s)
	}
}

func (f *cleanupFixture) list(query string) map[string]cleanupItem {
	f.t.Helper()
	out := map[string]cleanupItem{}
	for cursor, pages := "", 0; ; pages++ {
		var items []cleanupItem
		next := f.call("GET", "/items?limit=2&category="+query+"&cursor="+url.QueryEscape(cursor), nil, 200, &items)["next_cursor"].(string)
		for _, i := range items {
			if _, twice := out[i.FileID]; twice {
				f.t.Fatal("repeated", i.FileID)
			}
			out[i.FileID] = i
		}
		if next == "" || pages > 20 {
			return out
		}
		cursor = next
	}
}

func (f *cleanupFixture) ids(query string) string {
	f.t.Helper()
	return strings.Join(slices.Sorted(maps.Keys(f.list(query))), ",")
}

func (f *cleanupFixture) act(action, category string, i cleanupItem, keep *cleanupRef) cleanupResult {
	f.t.Helper()
	var out []cleanupResult
	target := cleanupTarget{cleanupRef{i.AccountID, i.FileID}, i.Version, keep}
	if action == "delete" {
		f.call("POST", "/delete", fiber.Map{"confirm": cleanupDeleteConfirm, "items": []cleanupTarget{target}}, 200, &out)
	} else {
		f.call("POST", "/actions", fiber.Map{"action": action, "category": category, "confirm": true, "items": []cleanupTarget{target}}, 200, &out)
	}
	return out[0]
}
