package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"math/rand/v2"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
	"golang.org/x/oauth2"
)

// indexFixture applies batches the way PostgreSQL does and counts row writes.
type indexFixture struct {
	categoryStore
	state          categoryState
	rows           map[string]DriveEntry
	gens           map[string]uuid.UUID
	writes, resets int
	checkpoint     int
}

func (s *indexFixture) Read(context.Context, accountWithProvider) (categoryState, error) {
	return s.state, nil
}

func (s *indexFixture) Write(_ context.Context, a accountWithProvider, st categoryState, b categoryBatch) error {
	if b.Reset {
		s.resets++
		s.writes += len(s.rows)
		clear(s.rows)
		s.state = categoryState{Revision: st.Revision + 1}
		return nil
	}
	drop := func(key string) {
		if _, ok := s.rows[key]; ok {
			s.writes++
			delete(s.rows, key)
		}
	}
	for _, id := range b.Removed {
		drop(id)
	}
	for _, f := range b.Files {
		key := f.ID
		if a.Provider.Slug != "google_drive" {
			key = f.Prefix + f.Name
		}
		if old, ok := s.rows[key]; !ok || s.gens[key] != b.Generation || old.Prefix != f.Prefix || old.Name != f.Name || old.Source != f.Source || !slices.Equal(old.ancestors, f.ancestors) {
			s.writes++
		}
		s.rows[key], s.gens[key] = f, b.Generation
	}
	if b.Complete && !b.Delta {
		for key := range maps.Clone(s.rows) {
			if s.gens[key] != b.Generation {
				drop(key)
			}
		}
	}
	s.checkpoint = max(s.checkpoint, len(b.Checkpoint))
	s.state = categoryState{Generation: b.Generation, Checkpoint: b.Checkpoint, Revision: st.Revision + 1, Indexed: st.Indexed || b.Complete}
	return nil
}

type fakeNode struct {
	ID, Name, Parent string
	Folder, Trashed  bool
	Foreign          bool
}

// fakeDrive logs one event per edited node only, never for its descendants.
type fakeDrive struct {
	mu    sync.Mutex
	t     *testing.T
	nodes map[string]*fakeNode
	log   []string
	calls int
	// during runs before each request, so edits can land inside a page.
	during func()
}

func (d *fakeDrive) edit(id string, change func(*fakeNode)) {
	n := d.nodes[id]
	if n == nil {
		n = &fakeNode{ID: id, Name: id, Parent: "me"}
		d.nodes[id] = n
	}
	change(n)
	d.log = append(d.log, id)
}

func (d *fakeDrive) path(n *fakeNode) (string, bool) {
	prefix := ""
	for at := n; ; {
		if at.Trashed {
			return "", false
		}
		if at.Parent == "me" {
			return prefix, true
		}
		at = d.nodes[at.Parent]
		prefix = at.Name + "/" + prefix
	}
}

func (d *fakeDrive) file(n *fakeNode) map[string]any {
	_, live := d.path(n)
	mime := "image/jpeg"
	if n.Folder {
		mime = "application/vnd.google-apps.folder"
	}
	return map[string]any{"id": n.ID, "name": n.Name, "mimeType": mime, "parents": []string{n.Parent}, "trashed": !live, "ownedByMe": !n.Foreign}
}

func (d *fakeDrive) RoundTrip(r *http.Request) (*http.Response, error) {
	reply := func(v any) (*http.Response, error) {
		raw, _ := json.Marshal(v)
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {"application/json"}}, Body: io.NopCloser(bytes.NewReader(raw)), Request: r}, nil
	}
	if strings.HasSuffix(r.URL.Path, "/token") {
		return reply(map[string]any{"access_token": "fake", "token_type": "Bearer", "expires_in": 86400})
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.during != nil {
		d.during()
	}
	d.calls++
	q := r.URL.Query()
	size, _ := strconv.Atoi(q.Get("pageSize"))
	switch path := strings.TrimPrefix(r.URL.Path, "/drive/v3"); path {
	case "/changes/startPageToken":
		return reply(map[string]any{"startPageToken": fmt.Sprint(len(d.log))})
	case "/changes":
		from, _ := strconv.Atoi(q.Get("pageToken"))
		to := min(len(d.log), from+size)
		changes := []any{}
		for _, id := range d.log[from:to] {
			changes = append(changes, map[string]any{"fileId": id, "file": d.file(d.nodes[id])})
		}
		next := "newStartPageToken"
		if to < len(d.log) {
			next = "nextPageToken"
		}
		return reply(map[string]any{"changes": changes, next: fmt.Sprint(to)})
	case "/files":
		parent, below := strings.CutSuffix(q.Get("q"), " in parents and trashed = false")
		var ids []string
		for id, n := range d.nodes {
			if _, live := d.path(n); live && (below && n.Parent == strings.Trim(parent, "'") || !below && !n.Folder) {
				ids = append(ids, id)
			}
		}
		slices.Sort(ids)
		// Continue by key, so edits between pages cannot shift the listing.
		ids = slices.DeleteFunc(ids, func(id string) bool { return id <= q.Get("pageToken") })
		to := min(len(ids), size)
		files := []any{}
		for _, id := range ids[:to] {
			files = append(files, d.file(d.nodes[id]))
		}
		out := map[string]any{"files": files}
		if to < len(ids) {
			out["nextPageToken"] = ids[to-1]
		}
		return reply(out)
	case "/files/root":
		return reply(map[string]any{"id": "me", "mimeType": "application/vnd.google-apps.folder"})
	default:
		n := d.nodes[strings.TrimPrefix(path, "/files/")]
		if n == nil {
			d.t.Error("unexpected request", path)
			return nil, io.ErrUnexpectedEOF
		}
		return reply(d.file(n))
	}
}

type driveFixture struct {
	*fakeDrive
	index   *indexFixture
	account accountWithProvider
	scanner categoryScanner
	ctx     context.Context
}

func newDriveFixture(t *testing.T) *driveFixture {
	d := &fakeDrive{t: t, nodes: map[string]*fakeNode{}}
	f := &driveFixture{fakeDrive: d, index: &indexFixture{rows: map[string]DriveEntry{}, gens: map[string]uuid.UUID{}}}
	f.account.ID = uuid.New()
	f.account.Provider.Slug = "google_drive"
	f.ctx = context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: d})
	r := connectors.Registry{GoogleClientID: "id", GoogleClientSecret: "secret", Credentials: func(context.Context, uuid.UUID) ([]byte, error) {
		return []byte(`{"refresh_token":"fake","access_token":"fake","expires_at":"2099-01-01T00:00:00Z"}`), nil
	}}
	f.scanner = categoryScanner{store: f.index, connect: func(ctx context.Context, a accountWithProvider) (connectors.Connector, error) {
		return r.CategoryConnector(ctx, connectors.AccountInput{ID: a.ID}, "oauth2_cloud", "google_drive")
	}}
	return f
}

// poll lets one deadline pass, then runs pages until the scanner rests on a
// completed change window.
func (f *driveFixture) poll() {
	f.t.Helper()
	time.Sleep(time.Hour)
	for range 2000 {
		delay, err := f.scanner.step(f.ctx, f.account, &categorySample{})
		if err != nil {
			f.t.Fatal(err)
		}
		if delay > 0 {
			return
		}
	}
	f.t.Fatal("scan did not settle")
}

func (f *driveFixture) check(label string) {
	f.t.Helper()
	want := map[string]string{}
	for id, n := range f.nodes {
		if prefix, live := f.path(n); live && !n.Folder {
			want[id] = prefix + n.Name
		}
	}
	got := map[string]string{}
	for id, e := range f.index.rows {
		got[id] = e.Prefix + e.Name
	}
	if !maps.Equal(got, want) {
		for id := range want {
			if got[id] != want[id] {
				f.t.Errorf("%s: %s indexed %q, want %q", label, id, got[id], want[id])
			}
		}
		f.t.Fatalf("%s: index has %d files, want %d", label, len(got), len(want))
	}
}

func TestCategoryFolderCost(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newDriveFixture(t)
		// 1,200 files: one folder holds 720, forty hold twelve each.
		f.nodes["big"] = &fakeNode{ID: "big", Name: "Big", Parent: "me", Folder: true}
		for i := range 1200 {
			parent := "big"
			if i >= 720 {
				parent = fmt.Sprintf("dir%d", i%40)
				f.nodes[parent] = &fakeNode{ID: parent, Name: parent, Parent: "me", Folder: true}
			}
			id := fmt.Sprintf("file%04d", i)
			f.nodes[id] = &fakeNode{ID: id, Name: id + ".jpg", Parent: parent}
		}
		folder := func(id string, change func(*fakeNode)) func() {
			return func() { f.edit(id, func(n *fakeNode) { n.Folder = true; change(n) }) }
		}
		for _, c := range []struct {
			name                  string
			edit                  func()
			calls, writes, resets int
		}{
			{"initial scan", func() {}, 1 << 20, 1200, 0},
			{"idle poll", func() {}, 1, 0, 0},
			{"folder recoloured", folder("big", func(*fakeNode) {}), 2, 0, 0},
			{"empty folder created", folder("new", func(*fakeNode) {}), 3, 0, 0},
			{"small folder renamed", folder("dir1", func(n *fakeNode) { n.Name = "Renamed" }), 5, 12, 0},
			{"small folder moved", folder("dir2", func(n *fakeNode) { n.Parent = "big" }), 6, 12, 0},
			{"large folder renamed", folder("big", func(n *fakeNode) { n.Name = "Huge" }), 1 << 20, 2400, 0},
			{"folder trashed", folder("dir3", func(n *fakeNode) { n.Trashed = true }), 1 << 20, 1 << 20, 1},
		} {
			c.edit()
			f.calls, f.index.writes, f.index.resets = 0, 0, 0
			f.poll()
			f.check(c.name)
			t.Logf("%-22s provider calls %4d, row writes %4d, index wipes %d", c.name, f.calls, f.index.writes, f.index.resets)
			if f.calls > c.calls || f.index.writes > c.writes || f.index.resets > c.resets {
				t.Errorf("%s exceeded its budget", c.name)
			}
		}
		t.Log("largest checkpoint", f.index.checkpoint)
		before := bytes.Clone(f.index.state.Checkpoint)
		f.index.state.Due = time.Now()
		f.poll()
		f.index.state.Due = time.Now()
		before = bytes.Clone(f.index.state.Checkpoint)
		f.poll()
		if !bytes.Equal(before, f.index.state.Checkpoint) {
			t.Error("idle poll rewrote its checkpoint")
		}
	})
}

// Random edits, including edits between requests, must converge on the live tree.
func TestCategoryFolderConvergence(t *testing.T) {
	for seed := range uint64(60) {
		t.Run(fmt.Sprint(seed), func(t *testing.T) {
			t.Parallel()
			synctest.Test(t, func(t *testing.T) {
				rng := rand.New(rand.NewPCG(seed, 763))
				f := newDriveFixture(t)
				var folders, files []string
				for i := range 25 {
					id := fmt.Sprintf("dir%d", i)
					parent := "me"
					if i > 0 && rng.IntN(3) > 0 {
						parent = folders[rng.IntN(len(folders))]
					}
					f.nodes[id] = &fakeNode{ID: id, Name: id, Parent: parent, Folder: true, Foreign: rng.IntN(8) == 0}
					folders = append(folders, id)
				}
				for i := range 100 {
					id := fmt.Sprintf("file%d", i)
					f.nodes[id] = &fakeNode{ID: id, Name: id, Parent: folders[rng.IntN(len(folders))]}
					files = append(files, id)
				}
				mutate := func() {
					list := folders
					if rng.IntN(3) == 0 {
						list = files
					}
					id := list[rng.IntN(len(list))]
					f.edit(id, func(n *fakeNode) {
						switch rng.IntN(6) {
						case 0, 1:
							n.Name = fmt.Sprintf("%s-%d", id, rng.IntN(3))
						case 2, 3:
							to := folders[rng.IntN(len(folders))]
							for at := to; at != "me"; at = f.nodes[at].Parent {
								if at == id {
									return // Never create a cycle.
								}
							}
							n.Parent = to
						case 4:
							n.Trashed = !n.Trashed
						}
					})
				}
				left := 30
				for round := range 12 {
					f.during = func() {
						if left > 0 && rng.IntN(8) == 0 {
							left--
							mutate()
						}
					}
					f.poll()
					f.during = nil
					f.poll()
					f.check(fmt.Sprint("round ", round))
					for range rng.IntN(4) {
						mutate()
					}
				}
			})
		})
	}
}
