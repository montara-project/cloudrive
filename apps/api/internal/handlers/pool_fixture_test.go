package handlers

import (
	"context"
	"encoding/json"
	"io"
	"maps"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// poolDrive is a fake Google with real sharing semantics: each file has an
// owner, a parent and the users allowed to see it.
type poolDrive struct {
	mu    sync.Mutex
	files map[string]*poolDriveFile
	users map[uuid.UUID]*poolDriveUser
	hook  func(account uuid.UUID, folder string)
	lists int
}
type poolDriveFile struct {
	parent, name, owner string
	folder              bool
	size                int64
	access              map[string]string // user -> writer|reader
}
type poolDriveUser struct {
	id  string
	q   connectors.PoolQuota
	err error
}
type poolDriveSource struct {
	d  *poolDrive
	id uuid.UUID
}

func (s poolDriveSource) get(id string) (connectors.PoolFile, *poolDriveUser, error) {
	u := s.d.users[s.id]
	if u.err != nil {
		return connectors.PoolFile{}, u, u.err
	}
	f := s.d.files[id]
	if f == nil || f.owner != u.id && f.access[u.id] == "" {
		return connectors.PoolFile{}, u, connectors.ErrMissing
	}
	write := f.owner == u.id || f.access[u.id] == "writer"
	out := connectors.PoolFile{ID: id, Name: f.name, MimeType: "text/plain", ParentID: f.parent, Folder: f.folder, OwnedByMe: f.owner == u.id,
		Owner: connectors.PoolIdentity{PermissionID: f.owner, Name: f.owner}, ModifiedAt: time.Unix(1700000000, 0), CanDownload: true, CanListChildren: f.folder, CanAddChildren: f.folder && write}
	if f.owner == u.id { // others do not see the address
		out.Owner.Email = f.owner + "@example.invalid"
	}
	if !f.folder {
		out.Size = &f.size
	}
	return out, u, nil
}

func (s poolDriveSource) PoolInspect(ctx context.Context, id string) (connectors.PoolFolder, error) {
	if s.d.hook != nil {
		s.d.hook(s.id, id)
	}
	s.d.mu.Lock()
	defer s.d.mu.Unlock()
	f, u, err := s.get(id)
	if err != nil {
		return connectors.PoolFolder{}, err
	}
	return connectors.PoolFolder{PoolFile: f, InMyDrive: f.OwnedByMe, Account: connectors.PoolIdentity{PermissionID: u.id, Email: u.id + "@example.invalid"}, Quota: u.q}, nil
}

func (s poolDriveSource) PoolList(ctx context.Context, id, token string) (connectors.PoolPage, error) {
	s.d.mu.Lock()
	defer s.d.mu.Unlock()
	s.d.lists++
	f, _, err := s.get(id)
	if err != nil {
		return connectors.PoolPage{}, err
	}
	page := connectors.PoolPage{Folder: f}
	for _, child := range slices.Sorted(maps.Keys(s.d.files)) {
		if s.d.files[child].parent != id || child <= token {
			continue
		}
		if len(page.Items) == 2 { // force Google pagination
			page.Next = page.Items[1].ID
			break
		}
		if c, _, err := s.get(child); err == nil {
			page.Items = append(page.Items, c)
		}
	}
	return page, nil
}

func (s poolDriveSource) PoolDiscover(ctx context.Context, token string) (connectors.PoolPage, error) {
	if token == "expired" {
		return connectors.PoolPage{}, connectors.ErrCategoryCursor
	}
	f, _, err := s.get("root1")
	return connectors.PoolPage{Items: []connectors.PoolFile{f}, Next: "more"}, err
}

type poolFixture struct {
	*scaleFixture
	drive                      *poolDrive
	h                          *poolHandler
	owner, editor, alias, solo uuid.UUID
}

func known(total, free int64) connectors.PoolQuota {
	return connectors.PoolQuota{Total: total, Usage: total - free, Free: free, LimitKnown: true}
}

func setupPools(t *testing.T) *poolFixture {
	f := &poolFixture{scaleFixture: setupScale(t), drive: &poolDrive{users: map[uuid.UUID]*poolDriveUser{}}}
	f.app.DB = f.db
	f.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1", f.org)
	both := map[string]string{"editor": "writer"}
	f.drive.files = map[string]*poolDriveFile{
		"root1":   {parent: "mydrive", name: "Shared", owner: "owner", folder: true, access: both},
		"sub":     {parent: "root1", name: "Sub", owner: "owner", folder: true, access: both},
		"deep":    {parent: "sub", name: "Deep", owner: "editor", folder: true, access: map[string]string{"owner": "writer"}},
		"a":       {parent: "root1", name: "a.txt", owner: "owner", size: 5, access: both},
		"b":       {parent: "root1", name: "B.txt", owner: "editor", size: 6, access: map[string]string{"owner": "writer"}},
		"private": {parent: "root1", name: "private.txt", owner: "owner", size: 7},
		"outside": {parent: "mydrive", name: "Outside", owner: "owner", folder: true, access: both},
	}
	f.owner = f.account(f.ws, "owner", known(100, 40))
	f.editor = f.account(f.ws, "editor", known(200, 90))
	f.alias = f.account(f.ws, "editor", known(200, 90))
	f.solo = f.account(f.ws, "solo", known(50, 50))
	f.h = &poolHandler{app: f.app, source: func(_ context.Context, a accountWithProvider) (connectors.GooglePoolSource, error) {
		return poolDriveSource{f.drive, a.ID}, nil
	}}
	const p = "/:wsId/pools"
	f.api.Get(p, f.h.List)
	f.api.Post(p, f.h.Create)
	f.api.Get(p+"/folders", f.h.Folders)
	f.api.Get(p+"/discover", f.h.Discover)
	f.api.Get(p+"/suggestions", f.h.Suggestions)
	f.api.Get(p+"/history", f.h.History)
	f.api.Get(p+"/locations", f.h.Locations)
	f.api.Get(p+"/:poolId", f.h.Get)
	f.api.Patch(p+"/:poolId", f.h.Update)
	f.api.Delete(p+"/:poolId", f.h.Delete)
	f.api.Post(p+"/:poolId/refresh", f.h.Refresh)
	f.api.Post(p+"/:poolId/members/share", f.h.ShareMember)
	f.api.Get(p+"/:poolId/files", f.h.Files)
	return f
}

func (f *poolFixture) account(ws uuid.UUID, user string, q connectors.PoolQuota) uuid.UUID {
	id := uuid.New()
	f.exec(`INSERT INTO storage_accounts(id,organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,status)
 SELECT $1,$2,$3,id,$4,$5,$6,'active' FROM providers WHERE slug='google_drive'`, id, f.org, ws, f.uid, user, id.String())
	f.t.Cleanup(func() { f.exec("DELETE FROM storage_accounts WHERE id=$1", id) })
	f.drive.users[id] = &poolDriveUser{id: user, q: q}
	return id
}

func (f *poolFixture) call(method, path string, body any, status int, out any) string {
	f.t.Helper()
	return f.callIn(f.ws, method, path, body, status, out)
}

func (f *poolFixture) callIn(ws uuid.UUID, method, path string, body any, status int, out any) string {
	f.t.Helper()
	raw, err := json.Marshal(body)
	if err != nil {
		f.t.Fatal(err)
	}
	req := httptest.NewRequest(method, "/"+ws.String()+"/pools"+path, strings.NewReader(string(raw)))
	req.Header.Set("Content-Type", "application/json")
	if strings.Contains(path, "outsider") {
		req.Header.Set("X-Outsider", "yes")
	}
	res, err := f.api.Test(req, fiber.TestConfig{Timeout: 20 * time.Second})
	if err != nil {
		f.t.Fatal(err)
	}
	defer res.Body.Close()
	data, err := io.ReadAll(res.Body)
	if err != nil || res.StatusCode != status {
		f.t.Fatalf("%s %s: got %d want %d: %s", method, path, res.StatusCode, status, data)
	}
	if out != nil {
		if err := json.Unmarshal(data, &struct{ Data any }{out}); err != nil {
			f.t.Fatal(err, string(data))
		}
	}
	return string(data)
}

func (f *poolFixture) create(members ...uuid.UUID) poolView {
	f.t.Helper()
	var p poolView
	f.call("POST", "", fiber.Map{"name": " Team ", "folder": "https://drive.google.com/drive/u/0/folders/root1?usp=sharing", "owner_account_id": f.owner, "member_account_ids": members}, 201, &p)
	return p
}

type poolFilePage struct {
	Data []struct {
		ID       string
		Owner    struct{ Email string }
		Accounts []uuid.UUID `json:"account_ids"`
	}
	Metadata struct {
		Total       int
		Partial     bool
		Breadcrumbs []poolCrumb
	}
}

func (f *poolFixture) files(pool uuid.UUID, query string) poolFilePage {
	f.t.Helper()
	var p poolFilePage
	if err := json.Unmarshal([]byte(f.call("GET", "/"+pool.String()+"/files"+query, nil, 200, nil)), &p); err != nil {
		f.t.Fatal(err)
	}
	return p
}

func (p poolFilePage) ids() string {
	out := []string{}
	for _, f := range p.Data {
		out = append(out, f.ID)
	}
	return strings.Join(out, ",")
}
