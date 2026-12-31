package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// fakeMover is an in-memory provider with the engine's promises: it recovers
// by key, never overwrites and only trashes what it verified.
type fakeMover struct {
	mu      sync.Mutex
	files   map[string]*fakeObject // by id
	next    int
	copies  int
	writes  int
	abandon [][]byte
	// before runs without the lock, ahead of each write.
	before func(op, name string, f *transferFile) error
}
type fakeObject struct {
	account        uuid.UUID
	parent, name   string
	folder, trash  bool
	data           string
	key            uuid.UUID
	blocked, wrong string
	audience       string
}

func (m *fakeMover) add(account uuid.UUID, parent, name, data string, folder bool) string {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.next++
	id := fmt.Sprintf("o%04d", m.next)
	m.files[id] = &fakeObject{account: account, parent: parent, name: name, data: data, folder: folder}
	return id
}

func (m *fakeMover) node(id string, f *fakeObject) transferNode {
	n := transferNode{Ref: transferRef{ID: id}, Name: f.name, Folder: f.folder, Size: int64(len(f.data)), Version: f.data, Checksum: "md5:" + f.data, MoveBlocked: f.blocked, Unsupported: f.wrong, Audience: f.audience}
	if f.folder {
		n.Size = -1
	}
	return n
}

func (m *fakeMover) Stat(_ context.Context, ep transferEndpoint, ref transferRef) (transferNode, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if ref == (transferRef{}) {
		return transferNode{Folder: true, Version: "root"}, nil
	}
	f := m.files[ref.ID]
	if f == nil || f.trash || f.account != ep.Account.ID {
		return transferNode{}, connectors.ErrMissing
	}
	return m.node(ref.ID, f), nil
}

func (m *fakeMover) List(_ context.Context, ep transferEndpoint, folder transferRef, cursor string) (transferPage, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	var p transferPage
	for i := 1; i <= m.next; i++ {
		id := fmt.Sprintf("o%04d", i)
		f := m.files[id]
		if f == nil || id <= cursor || f.trash || f.account != ep.Account.ID || f.parent != folder.ID {
			continue
		}
		if len(p.Items) == 2 {
			p.Next = p.Items[1].Ref.ID
			break
		}
		p.Items = append(p.Items, m.node(id, f))
	}
	return p, nil
}

func (m *fakeMover) put(ep transferEndpoint, parent transferRef, name string, key uuid.UUID, data string, folder bool) (transferNode, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for id, f := range m.files {
		if f.account == ep.Account.ID && f.parent == parent.ID && !f.trash {
			if f.key == key {
				return m.node(id, f), nil
			}
			if f.name == name {
				return transferNode{}, connectors.ErrCollision
			}
		}
	}
	m.next++
	m.writes++
	id := fmt.Sprintf("o%04d", m.next)
	m.files[id] = &fakeObject{account: ep.Account.ID, parent: parent.ID, name: name, data: data, folder: folder, key: key}
	return m.node(id, m.files[id]), nil
}

func (m *fakeMover) hook(op, name string, f *transferFile) error {
	if m.before == nil {
		return nil
	}
	return m.before(op, name, f)
}

func (m *fakeMover) EnsureFolder(_ context.Context, ep transferEndpoint, parent transferRef, name string, key uuid.UUID) (transferNode, error) {
	if err := m.hook("folder", name, nil); err != nil {
		return transferNode{}, err
	}
	return m.put(ep, parent, name, key, "", true)
}

// movable blocks a live source like the engine does.
func movable(f transferFile, n transferNode) error {
	switch {
	case !f.Move || n.MoveBlocked == "":
		return nil
	case n.MoveBlocked != "shared" || f.Force == "":
		return connectors.ErrMoverShared
	case f.Force != n.Audience:
		return connectors.ErrMoverAudience
	}
	return nil
}

func (m *fakeMover) CopyFile(ctx context.Context, f transferFile) (transferNode, error) {
	if err := f.Throttle(ctx, len(f.Node.Version)); err != nil {
		return transferNode{}, err
	}
	if err := m.hook("copy", f.Node.Name, &f); err != nil {
		return transferNode{}, err
	}
	if n, err := m.Stat(ctx, f.Source, f.Node.Ref); err != nil || n.Version != f.Node.Version {
		return n, connectors.ErrTransferChanged
	} else if err = movable(f, n); err != nil {
		return n, err
	}
	if err := f.Save(ctx, []byte("sum:"+f.Node.Version), f.Node.Size); err != nil {
		return transferNode{}, err
	}
	if err := f.Authorize(ctx); err != nil {
		return transferNode{}, err
	}
	m.mu.Lock()
	m.copies++
	m.mu.Unlock()
	n, err := m.put(f.Dest, f.Parent, f.Name, f.Key, f.Node.Version, false)
	if err != nil {
		return n, err
	}
	return n, m.hook("copied", f.Node.Name, &f)
}

func (m *fakeMover) trash(ref transferRef) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.files[ref.ID].trash = true
}

func (m *fakeMover) TrashSource(ctx context.Context, f transferFile, copied transferNode) error {
	if err := m.hook("trash", f.Node.Name, &f); err != nil {
		return err
	}
	if m.trashed(f.Node.Ref) {
		return nil // the queue must not believe this without a proof
	}
	if string(f.Checkpoint) != "sum:"+f.Node.Version {
		return connectors.ErrTransferChanged // no proof of what was copied
	}
	if n, err := m.Stat(ctx, f.Dest, copied.Ref); err != nil || n.Version != f.Node.Version {
		return connectors.ErrTransferChanged
	}
	if n, err := m.Stat(ctx, f.Source, f.Node.Ref); err != nil || n.Version != f.Node.Version {
		return connectors.ErrTransferChanged
	} else if err = movable(f, n); err != nil {
		return err
	}
	return m.hide(ctx, f)
}

// hide stores the proof before and after, as the engine promises.
func (m *fakeMover) hide(ctx context.Context, f transferFile) error {
	if err := f.SaveProof(ctx, []byte("intent:"+f.Node.Ref.ID)); err != nil {
		return err
	}
	m.trash(f.Node.Ref)
	if err := m.hook("trashed", f.Node.Name, &f); err != nil {
		return err
	}
	return f.SaveProof(ctx, []byte("done:"+f.Node.Ref.ID))
}

func (m *fakeMover) trashed(ref transferRef) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.files[ref.ID] != nil && m.files[ref.ID].trash
}

func (m *fakeMover) TrashFolder(ctx context.Context, f transferFile) error {
	if m.trashed(f.Node.Ref) {
		return nil
	}
	if p, err := m.List(ctx, f.Source, f.Node.Ref, ""); err != nil || len(p.Items) > 0 {
		return connectors.ErrTransferChanged
	}
	return m.hide(ctx, f)
}

func (m *fakeMover) RestoreSource(ctx context.Context, f transferFile) error {
	if err := m.hook("restore", f.Node.Name, &f); err != nil {
		return err
	}
	if f.Dest.Conn != nil || !strings.HasSuffix(string(f.Proof), ":"+f.Node.Ref.ID) {
		return fmt.Errorf("restore got a destination or no proof: %q", f.Proof)
	}
	if err := f.Authorize(ctx); err != nil {
		return err
	}
	err := func() error {
		m.mu.Lock()
		defer m.mu.Unlock()
		o := m.files[f.Node.Ref.ID]
		if o == nil || o.account != f.Source.Account.ID || o.parent != "" && m.files[o.parent].trash {
			return connectors.ErrMissing
		}
		for _, other := range m.files {
			if o.trash && other != o && !other.trash && other.account == o.account && other.parent == o.parent && other.name == o.name {
				return connectors.ErrCollision
			}
		}
		o.trash = false
		return nil
	}()
	if err != nil {
		return err
	}
	return m.hook("restored", f.Node.Name, &f)
}

func (m *fakeMover) Compare(a, b transferNode) string {
	if a.Checksum == b.Checksum {
		return "same"
	}
	return "different"
}
func (m *fakeMover) CheckMove(context.Context, transferFile) error { return connectors.ErrDenied }
func (m *fakeMover) Abandon(_ context.Context, f transferFile) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.abandon = append(m.abandon, f.Checkpoint)
	return nil
}

type fakeHolds struct {
	mu   sync.Mutex
	free int64
	held map[uuid.UUID]int64
}

func (h *fakeHolds) Free(context.Context, uuid.UUID, uuid.UUID) (*int64, error) { return &h.free, nil }
func (h *fakeHolds) Reserve(_ context.Context, id, _, _ uuid.UUID, n int64) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if n > h.free {
		return errTransferFull
	}
	h.held[id] = n
	return nil
}
func (h *fakeHolds) Confirm(_ context.Context, id uuid.UUID) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if _, ok := h.held[id]; !ok {
		return errTransferFull
	}
	return nil
}
func (h *fakeHolds) Extend(context.Context, uuid.UUID) error { return nil }
func (h *fakeHolds) Finish(_ context.Context, id uuid.UUID, _ bool) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.held, id)
	return nil
}

type transferFixture struct {
	*poolFixture
	m        *fakeMover
	holds    *fakeHolds
	src, dst uuid.UUID
}

func setupTransfer(t *testing.T) *transferFixture {
	f := &transferFixture{poolFixture: setupPools(t), m: &fakeMover{files: map[string]*fakeObject{}}, holds: &fakeHolds{free: 1 << 40, held: map[uuid.UUID]int64{}}}
	f.src, f.dst = f.owner, f.editor
	engine, holds := newTransferEngine, newTransferHolds
	newTransferEngine = func(*app.Application) transferEngine { return f.m }
	newTransferHolds = func(*app.Application) transferHolds { return f.holds }
	t.Cleanup(func() { newTransferEngine, newTransferHolds = engine, holds })
	f.app.Connectors = &connectors.Registry{GoogleClientID: "id", GoogleClientSecret: "secret", AllowPrivateEndpoints: true, Version: f.app.AccountsVersion,
		Credentials: func(context.Context, uuid.UUID) ([]byte, error) {
			return []byte(`{"access_token":"a","refresh_token":"r"}`), nil
		}}
	(&s3GatewayHandler{app: f.app}).RegisterTransfer(f.poolFixture.api.Group("/v1"), func(c fiber.Ctx) error { return c.Next() })
	return f
}

// worker starts a real worker. Retries come at once.
func (f *transferFixture) worker() (stop func()) {
	center, err := newTransferCenter(f.app)
	if err != nil {
		f.t.Fatal(err)
	}
	center.retry = func(int, string) time.Duration { return 0 }
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { defer close(done); center.work(ctx, 20*time.Millisecond) }()
	var once sync.Once
	stop = func() { once.Do(func() { cancel(); <-done }) }
	f.t.Cleanup(stop)
	return stop
}

func (f *transferFixture) http(method, path string, body any, want int, out any) string {
	f.t.Helper()
	return f.httpIn(f.ws, method, path, body, want, out)
}

func (f *transferFixture) httpIn(ws uuid.UUID, method, path string, body any, want int, out any) string {
	f.t.Helper()
	raw, _ := json.Marshal(body)
	req := httptest.NewRequest(method, "/v1/workspaces/"+ws.String()+"/manager/transfers"+path, bytes.NewReader(raw))
	if strings.Contains(path, "outsider") {
		req.Header.Set("X-Outsider", "yes")
	}
	res, err := f.poolFixture.api.Test(req, fiber.TestConfig{Timeout: 20 * time.Second})
	if err != nil {
		f.t.Fatal(err)
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(res.Body)
	if res.StatusCode != want {
		f.t.Fatalf("%s %s: got %d want %d: %s", method, path, res.StatusCode, want, data)
	}
	if out != nil {
		if err := json.Unmarshal(data, &struct{ Data any }{out}); err != nil {
			f.t.Fatal(err)
		}
	}
	return string(data)
}

func (f *transferFixture) body(op string, ids ...string) fiber.Map {
	items := []fiber.Map{}
	for _, id := range ids {
		items = append(items, fiber.Map{"id": id})
	}
	return fiber.Map{"idempotency_key": uuid.New(), "operation": op, "source_account_id": f.src, "items": items,
		"destination": fiber.Map{"account_id": f.dst}, "file_conflict": "ask", "folder_conflict": "ask"}
}

func (f *transferFixture) create(body fiber.Map) (j TransferJob) {
	f.t.Helper()
	f.http("POST", "", body, 201, &j)
	return j
}

func (f *transferFixture) wait(id uuid.UUID, want string) (j TransferJob) {
	f.t.Helper()
	for end := time.Now().Add(15 * time.Second); time.Now().Before(end); time.Sleep(20 * time.Millisecond) {
		if f.http("GET", "/"+id.String(), nil, 200, &j); j.Status == want && (want != "canceled" || j.FinishedAt != nil) {
			return j
		}
	}
	f.t.Fatalf("want %s, got %+v", want, j)
	return j
}

func (f *transferFixture) approve(id uuid.UUID) {
	f.t.Helper()
	j := f.wait(id, "review")
	f.http("POST", "/"+id.String()+"/approve", fiber.Map{"plan": j.Plan, "confirm_move": true}, 200, nil)
}

func (f *transferFixture) items(id uuid.UUID, filter string) []transferItem {
	f.t.Helper()
	var all []transferItem
	for cursor := ""; ; {
		var p struct {
			Items []transferItem
			Next  string
		}
		f.http("GET", "/"+id.String()+"/items?limit=2&filter="+filter+"&cursor="+cursor, nil, 200, &p)
		all = append(all, p.Items...)
		if cursor = p.Next; cursor == "" {
			return all
		}
	}
}

// live lists what an account shows, as sorted full paths.
func (f *transferFixture) live(account uuid.UUID) string {
	f.m.mu.Lock()
	defer f.m.mu.Unlock()
	var out []string
	var walk func(parent, prefix string)
	walk = func(parent, prefix string) {
		for i := 1; i <= f.m.next; i++ {
			id := fmt.Sprintf("o%04d", i)
			if o := f.m.files[id]; o != nil && !o.trash && o.account == account && o.parent == parent {
				if o.folder {
					out = append(out, prefix+o.name+"/")
					walk(id, prefix+o.name+"/")
				} else {
					out = append(out, prefix+o.name+"="+o.data)
				}
			}
		}
	}
	walk("", "")
	slices.Sort(out)
	return strings.Join(out, " ")
}
