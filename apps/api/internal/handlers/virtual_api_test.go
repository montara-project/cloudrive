package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// memoryPool is the pool contract the API relies on, without providers.
type memoryPool struct {
	connectors.Connector
	files  map[string][]byte
	tokens map[string]string
	fail   error
}

func (m *memoryPool) object(key string) connectors.Object {
	return connectors.Object{Key: key, Size: int64(len(m.files[key])), LastModified: time.Unix(1, 0)}
}
func (m *memoryPool) PutObject(_ context.Context, key string, r io.Reader, _ int64, _ string) (connectors.Object, error) {
	if m.fail != nil {
		return connectors.Object{}, m.fail
	}
	raw, err := io.ReadAll(r)
	if err != nil {
		return connectors.Object{}, err
	}
	m.files[key] = raw
	return m.object(key), nil
}
func (m *memoryPool) CreateObject(ctx context.Context, key string, r io.Reader, size int64, mime, token string) (connectors.Object, error) {
	if _, ok := m.files[key]; ok {
		if m.tokens[key] == token {
			return m.object(key), nil
		}
		return connectors.Object{}, connectors.ErrCollision
	}
	m.tokens[key] = token
	return m.PutObject(ctx, key, r, size, mime)
}
func (m *memoryPool) GetObject(_ context.Context, key string) (io.ReadCloser, connectors.Object, error) {
	raw, ok := m.files[key]
	if !ok {
		return nil, connectors.Object{}, connectors.ErrMissing
	}
	return io.NopCloser(bytes.NewReader(raw)), m.object(key), nil
}
func (m *memoryPool) StatObject(_ context.Context, key string) (connectors.Object, error) {
	if _, ok := m.files[key]; !ok {
		return connectors.Object{}, connectors.ErrMissing
	}
	return m.object(key), nil
}
func (m *memoryPool) DeleteObject(_ context.Context, key string) error {
	if _, ok := m.files[key]; !ok {
		return connectors.ErrMissing
	}
	delete(m.files, key)
	return nil
}
func (m *memoryPool) ListObjects(_ context.Context, prefix, delimiter, cursor string, limit int) (connectors.ListPage, error) {
	if prefix != "docs/" || delimiter != "/" || cursor != "c1" || limit != 2 {
		return connectors.ListPage{}, connectors.ErrInvalidPath
	}
	return connectors.ListPage{CommonPrefixes: []string{"docs/sub/"}, Objects: []connectors.Object{{Key: "docs/"}, m.object("docs/a.txt")},
		IsTruncated: true, NextContinuationToken: "c2"}, nil
}

type virtualFixture struct {
	*poolFixture
	pool *memoryPool
}

func setupVirtual(t *testing.T) *virtualFixture {
	f := &virtualFixture{setupPools(t), &memoryPool{files: map[string][]byte{}, tokens: map[string]string{}}}
	h := &virtualAPI{app: f.app, open: func(ctx context.Context, a *app.Application, ws, pool uuid.UUID) (connectors.Connector, error) {
		if _, err := loadVirtualPool(ctx, a.DB, ws, pool); err != nil {
			return nil, err
		}
		return f.pool, nil
	}, members: func(context.Context, *app.Application, uuid.UUID, uuid.UUID) ([]virtualMemberUse, error) {
		free := int64(7)
		return []virtualMemberUse{{AccountID: f.owner, Status: "ok", Free: &free}, {AccountID: f.solo, Status: "unavailable"}}, nil
	}}
	h.register(f.api, func(c fiber.Ctx) error { return c.Next() })
	return f
}

func (f *virtualFixture) do(ws uuid.UUID, method, path string, body any, status int, out any) (string, fiber.Map) {
	f.t.Helper()
	return f.send(method, "/"+ws.String()+"/virtual-pools"+path, body, status, out)
}

func (f *virtualFixture) send(method, path string, body any, status int, out any) (string, fiber.Map) {
	f.t.Helper()
	raw, ok := body.(string)
	if !ok {
		b, _ := json.Marshal(body)
		raw = string(b)
	}
	req := httptest.NewRequest(method, path, strings.NewReader(raw))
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
		f.t.Fatalf("%s %s: got %d want %d: %s %v", method, path, res.StatusCode, status, data, err)
	}
	if out != nil {
		if err := json.Unmarshal(data, out); err != nil {
			f.t.Fatal(err, string(data))
		}
	}
	return string(data), fiber.Map{"disposition": res.Header.Get("Content-Disposition"), "sniff": res.Header.Get("X-Content-Type-Options")}
}

type virtualReply struct{ Data virtualPoolView }

func TestVirtualPoolConfigPostgres(t *testing.T) {
	f := setupVirtual(t)
	member := func(id uuid.UUID) fiber.Map { return fiber.Map{"account_id": id} }
	body := func(name string, members ...fiber.Map) fiber.Map { return fiber.Map{"name": name, "members": members} }
	foreign := f.account(f.other, "foreign", known(1, 1))

	for _, bad := range []any{"{", body("x"), body("", member(f.owner)), body("x", member(f.owner), member(f.owner)), fiber.Map{"name": "x"},
		body("x", fiber.Map{"account_id": f.owner, "reserve_bytes": -1}), body("x", fiber.Map{"account_id": f.owner, "limit_bytes": 0}),
		fiber.Map{"name": "x", "policy": "random", "members": []fiber.Map{member(f.owner)}},
		fiber.Map{"name": "x", "members": []fiber.Map{member(f.owner)}, "rules": []fiber.Map{{"account_id": f.solo}}},
		fiber.Map{"name": "x", "members": []fiber.Map{member(f.owner)}, "rules": []fiber.Map{{"account_id": f.owner, "min_bytes": 2, "max_bytes": 1}}}} {
		f.do(f.ws, "POST", "", bad, 400, nil)
	}
	f.do(f.ws, "POST", "", body("x", member(foreign)), 404, nil)
	var list struct{ Data []virtualPoolView }
	if f.do(f.ws, "GET", "", nil, 200, &list); len(list.Data) != 0 {
		t.Fatal("a refused request left a pool", list)
	}

	var got virtualReply
	f.do(f.ws, "POST", "", fiber.Map{"name": " Team ", "policy": "rules", "members": []fiber.Map{member(f.solo), {"account_id": f.owner, "limit_bytes": 9}},
		"rules": []fiber.Map{{"prefix": "docs/", "extensions": []string{".PDF"}, "min_bytes": 0, "account_id": f.owner}}}, 201, &got)
	p := got.Data
	if p.Name != "Team" || p.Policy != "rules" || len(p.Members) != 2 || p.Members[0].AccountID != f.solo || p.Members[1].Priority != 1 || *p.Members[1].Limit != 9 ||
		!strings.Contains(string(p.Rules), `"pdf"`) || !strings.Contains(string(p.Rules), `"min_bytes"`) || strings.Contains(string(p.Rules), "max_bytes") {
		t.Fatalf("create %+v %s", p, p.Rules)
	}
	id := "/" + p.ID.String()
	f.do(f.ws, "POST", "", body("TEAM", member(f.owner)), 409, nil)
	if f.do(f.ws, "GET", id, nil, 200, &got); got.Data.Members[0].Status != "unavailable" || *got.Data.Members[1].Free != 7 {
		t.Fatalf("live use %+v", got.Data.Members)
	}
	f.do(f.ws, "PATCH", id, fiber.Map{}, 400, nil)
	f.do(f.ws, "PATCH", id, fiber.Map{"members": []fiber.Map{member(f.solo)}}, 400, nil) // the rule still names the owner

	// A used account and its pool stay until the last byte is gone.
	f.exec("INSERT INTO virtual_placements(id,pool_id,account_id,bytes) VALUES($1,$2,$3,5)", uuid.New(), p.ID, f.solo)
	t.Cleanup(func() { f.exec("DELETE FROM virtual_placements WHERE pool_id=$1", p.ID) })
	drop := fiber.Map{"name": "Renamed", "members": []fiber.Map{member(f.owner)}, "rules": []fiber.Map{}}
	f.do(f.ws, "PATCH", id, drop, 409, nil)
	f.do(f.ws, "DELETE", id, nil, 409, nil)
	f.exec("UPDATE storage_accounts SET deleted_at=now() WHERE id=$1", f.solo)
	if f.do(f.ws, "GET", id, nil, 200, &got); got.Data.Name != "Team" || len(got.Data.Members) != 2 || got.Data.Members[0].Status != "disconnected" || got.Data.Members[0].Used != 5 {
		t.Fatalf("a refused change was kept %+v", got.Data)
	}
	f.exec("DELETE FROM virtual_placements WHERE pool_id=$1", p.ID)
	if f.do(f.ws, "PATCH", id, drop, 200, &got); got.Data.Name != "Renamed" || got.Data.Policy != "rules" || len(got.Data.Members) != 1 || string(got.Data.Rules) != "[]" {
		t.Fatalf("update %+v", got.Data)
	}
	f.do(f.ws, "PATCH", id, fiber.Map{"members": []fiber.Map{member(f.solo)}}, 404, nil) // disconnected accounts cannot join

	// Isolation and roles.
	calls := []struct{ method, path string }{{"GET", id}, {"GET", id + "/files"}, {"GET", id + "/download?key=a"},
		{"PATCH", id}, {"DELETE", id}, {"PUT", id + "/upload?key=a"}, {"DELETE", id + "/files?key=a"}}
	for _, call := range calls {
		f.do(f.other, call.method, call.path, fiber.Map{"name": "stolen"}, 404, nil)
		f.do(f.ws, call.method, call.path+map[bool]string{true: "&", false: "?"}[strings.Contains(call.path, "?")]+"x=outsider", fiber.Map{"name": "stolen"}, 403, nil)
	}
	f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
	f.do(f.ws, "GET", id, nil, 200, nil)
	f.do(f.ws, "POST", "", body("y", member(f.owner)), 403, nil)
	for _, call := range calls[3:] {
		f.do(f.ws, call.method, call.path, fiber.Map{"name": "stolen"}, 403, nil)
	}
	f.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1", f.org)
	f.do(f.ws, "DELETE", id, nil, 200, nil)
	f.do(f.ws, "GET", id, nil, 404, nil)
}

func TestVirtualPoolFilesPostgres(t *testing.T) {
	f := setupVirtual(t)
	var got virtualReply
	f.do(f.ws, "POST", "", fiber.Map{"name": "Files", "members": []fiber.Map{{"account_id": f.owner}}}, 201, &got)
	id := "/" + got.Data.ID.String()
	token := uuid.NewString()
	upload := func(key, query, body string, status int) string {
		t.Helper()
		raw, _ := f.do(f.ws, "PUT", id+"/upload?key="+url.QueryEscape(key)+query, body, status, nil)
		return raw
	}
	upload("docs/a.txt", "&upload_id="+token, "one", 200)
	upload("docs/a.txt", "&upload_id="+token, "one", 200) // retry after a lost reply
	if raw := upload("docs/a.txt", "", "two", 409); !strings.Contains(raw, `"canReplace":true`) || string(f.pool.files["docs/a.txt"]) != "one" {
		t.Fatal("overwritten without replace", raw)
	}
	upload("docs/a.txt", "&replace=true", "three", 200)
	upload("empty", "", "", 200)
	for _, key := range []string{"", "/a", "a/../b", "a//b", "a/", strings.Repeat("k", virtualMaxKey+1)} {
		upload(key, "", "x", 400)
	}
	upload("b", "&upload_id=nope", "x", 400)
	f.pool.fail = ErrCapacityFull
	upload("full", "", "x", 422)
	f.pool.fail = io.ErrUnexpectedEOF
	if raw := upload("lost", "", "x", 502); strings.Contains(raw, "EOF") {
		t.Fatal("provider text leaked", raw)
	}
	f.pool.fail = connectors.ErrPoolUnavailable
	upload("offline", "", "x", 502)
	f.pool.fail = nil

	var page struct {
		Data     []virtualEntry
		Metadata struct {
			Next *string `json:"next_cursor"`
		}
	}
	f.do(f.ws, "GET", id+"/files?prefix=docs&cursor=c1&limit=2", nil, 200, &page)
	if len(page.Data) != 2 || page.Data[0].Type != "folder" || page.Data[0].Name != "sub" || page.Data[1].Name != "a.txt" || *page.Data[1].Size != 5 || *page.Metadata.Next != "c2" {
		t.Fatalf("page %+v", page)
	}
	f.do(f.ws, "GET", id+"/files?limit=501", nil, 400, nil)
	raw, head := f.do(f.ws, "GET", id+"/download?key=docs/a.txt", nil, 200, nil)
	if raw != "three" || head["disposition"] != "attachment; filename=a.txt" || head["sniff"] != "nosniff" {
		t.Fatal("download", raw, head)
	}
	f.do(f.ws, "GET", id+"/download?key=none", nil, 404, nil)
	f.do(f.ws, "DELETE", id+"/files?key=docs/a.txt", nil, 204, nil)
	f.do(f.ws, "DELETE", id+"/files?key=docs/a.txt", nil, 404, nil)
	f.do(f.ws, "DELETE", id+"/files", nil, 400, nil)
}

// The whole path on real parts: API, engine, placement and a provider.
func TestVirtualPoolLocalPostgres(t *testing.T) {
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("LOCAL_STORAGE_ROOT", dir)
	f := setupPools(t)
	RegisterVirtualPools(f.api, f.app, func(c fiber.Ctx) error { return c.Next() })
	v := &virtualFixture{poolFixture: f}
	var provider uuid.UUID
	if err := f.db.QueryRow("SELECT id FROM providers WHERE slug='local'").Scan(&provider); err != nil {
		t.Fatal(err)
	}
	account := func(name string) uuid.UUID {
		if err := os.Mkdir(filepath.Join(dir, name), 0o700); err != nil {
			t.Fatal(err)
		}
		id := uuid.New()
		if err := f.app.Repositories.StorageAccount.Create(t.Context(), models.StorageAccount{ID: id, OrganizationID: f.org, WorkspaceID: f.ws, ProviderID: provider,
			OwnerUserID: f.uid, DisplayName: name, ExternalAccountID: id.String(), Status: "active"}, []byte(`{"subfolder":"`+name+`"}`)); err != nil {
			t.Fatal(err)
		}
		return id
	}
	small, large := account("small"), account("large")
	stored := func(name string) (all []string) {
		files, err := os.ReadDir(filepath.Join(dir, name))
		if err != nil {
			t.Fatal(err)
		}
		for _, file := range files {
			raw, err := os.ReadFile(filepath.Join(dir, name, file.Name()))
			if err != nil || !connectors.IsVirtualBlob(file.Name()) {
				t.Fatal(file.Name(), err)
			}
			all = append(all, string(raw))
		}
		return all
	}
	var got virtualReply
	base := "/workspaces/" + f.ws.String() + "/virtual-pools"
	call := func(method, path string, body any, status int, out any) string {
		t.Helper()
		raw, _ := v.send(method, base+path, body, status, out)
		return raw
	}
	call("POST", "", fiber.Map{"name": "Real", "members": []fiber.Map{{"account_id": small, "limit_bytes": 4}, {"account_id": large}}}, 201, &got)
	id := "/" + got.Data.ID.String()
	put := id + "/upload?key=docs/a.txt"
	token := "&upload_id=" + uuid.NewString()
	call("PUT", put+token, "hello", 200, nil)
	call("PUT", put+token, "hello", 200, nil)
	call("PUT", put, "other", 409, nil)
	if a, b := stored("small"), stored("large"); len(a) != 0 || len(b) != 1 || b[0] != "hello" {
		t.Fatal("the limit was ignored or a retry wrote twice", a, b)
	}
	call("PUT", put+"&replace=true", "new", 200, nil)
	if raw := call("GET", id+"/download?key=docs/a.txt", nil, 200, nil); raw != "new" {
		t.Fatal(raw)
	}
	if a, b := stored("small"), stored("large"); len(a) != 1 || len(b) != 0 {
		t.Fatal("replace left old bytes", a, b)
	}
	var page struct{ Data []virtualEntry }
	if call("GET", id+"/files", nil, 200, &page); len(page.Data) != 1 || page.Data[0].Key != "docs/" {
		t.Fatalf("list %+v", page)
	}
	if call("GET", id, nil, 200, &got); got.Data.Members[0].Used != 3 || got.Data.Members[0].Status != "ok" {
		t.Fatalf("use %+v", got.Data.Members)
	}
	call("DELETE", id, nil, 409, nil)
	call("DELETE", id+"/files?key=docs/a.txt", nil, 204, nil)
	if a := stored("small"); len(a) != 0 {
		t.Fatal("deleted file still stored", a)
	}
	call("DELETE", id, nil, 200, nil)
}
