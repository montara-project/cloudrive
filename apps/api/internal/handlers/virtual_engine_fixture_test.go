package handlers

import (
	"bytes"
	"context"
	"crypto/md5"
	"errors"
	"fmt"
	"io"
	"strings"
	"sync"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

// memoryStore stands in for the providers. Placement and the database are real.
type memoryStore struct {
	mu    sync.Mutex
	files map[uuid.UUID]map[string][]byte
	md5   bool // report an MD5 ETag, as S3 does
	// fault runs inside a call. For "put" stored tells whether the bytes arrived.
	fault func(op string, account uuid.UUID) (err error, stored bool)
	puts  int
}

type memoryAccount struct {
	connectors.Connector
	s  *memoryStore
	id uuid.UUID
}

func (m memoryAccount) check(op string) (error, bool) {
	m.s.mu.Lock()
	fault := m.s.fault
	m.s.mu.Unlock()
	if fault == nil {
		return nil, true
	}
	return fault(op, m.id)
}

func (m memoryAccount) PutObject(_ context.Context, key string, r io.Reader, size int64, _ string) (connectors.Object, error) {
	if err, _ := m.check("start"); err != nil {
		return connectors.Object{}, err
	}
	raw, err := io.ReadAll(r)
	if err != nil {
		return connectors.Object{}, err
	}
	err, stored := m.check("put")
	m.s.mu.Lock()
	defer m.s.mu.Unlock()
	m.s.puts++
	if stored {
		if m.s.files[m.id] == nil {
			m.s.files[m.id] = map[string][]byte{}
		}
		if _, ok := m.s.files[m.id][key]; ok {
			panic("provider file name was used twice")
		}
		m.s.files[m.id][key] = raw
	}
	if err != nil {
		return connectors.Object{}, err
	}
	etag := "opaque"
	if m.s.md5 {
		etag = fmt.Sprintf("%x", md5.Sum(raw))
	}
	return connectors.Object{Key: key, Size: size, ETag: etag}, nil
}

func (m memoryAccount) GetObject(_ context.Context, key string) (io.ReadCloser, connectors.Object, error) {
	if err, _ := m.check("get"); err != nil {
		return nil, connectors.Object{}, err
	}
	m.s.mu.Lock()
	defer m.s.mu.Unlock()
	raw, ok := m.s.files[m.id][key]
	if !ok {
		return nil, connectors.Object{}, connectors.ErrMissing
	}
	return io.NopCloser(bytes.NewReader(raw)), connectors.Object{Key: key, Size: int64(len(raw))}, nil
}

func (m memoryAccount) DeleteObject(_ context.Context, key string) error {
	if err, _ := m.check("delete"); err != nil {
		return err
	}
	m.s.mu.Lock()
	defer m.s.mu.Unlock()
	if _, ok := m.s.files[m.id][key]; !ok {
		return connectors.ErrMissing
	}
	delete(m.s.files[m.id], key)
	return nil
}

type engineFixture struct {
	*placeFixture
	*virtualEngine
	store *memoryStore
	moved bool // the accounts now point at other storage
}

func setupEngine(t *testing.T) *engineFixture {
	f := &engineFixture{placeFixture: setupPlace(t, "priority"), store: &memoryStore{files: map[uuid.UUID]map[string][]byte{}}}
	for i, id := range []uuid.UUID{f.owner, f.solo} {
		f.exec("INSERT INTO virtual_pool_members(pool_id,account_id,priority) VALUES($1,$2,$3)", f.placeFixture.pool, id, i)
	}
	t.Cleanup(func() {
		f.exec("DELETE FROM virtual_blobs WHERE pool_id=$1", f.virtualEngine.pool)
		f.exec("DELETE FROM virtual_objects WHERE pool_id=$1", f.virtualEngine.pool)
	})
	f.restart()
	return f
}

// restart drops all process state of the engine.
func (f *engineFixture) restart() {
	e := newVirtualEngine(f.placeFixture.app, f.placeFixture.ws, f.placeFixture.pool)
	place, open := e.place, e.open
	e.place = func(ctx context.Context, need virtualNeed) (virtualTarget, error) {
		t, err := place(ctx, need)
		t.Conn = memoryAccount{s: f.store, id: t.Account}
		return t, err
	}
	e.open = func(ctx context.Context, account uuid.UUID) (virtualTarget, error) {
		t, err := open(ctx, account)
		t.Conn = memoryAccount{s: f.store, id: account}
		if f.moved {
			t.Owner = "elsewhere"
		}
		return t, err
	}
	f.virtualEngine = e
}

func (f *engineFixture) fail(fault func(op string, account uuid.UUID) (error, bool)) {
	f.store.mu.Lock()
	defer f.store.mu.Unlock()
	f.store.fault = fault
}

func (f *engineFixture) write(key, content string) connectors.Object {
	f.t.Helper()
	o, err := f.PutObject(f.t.Context(), key, strings.NewReader(content), int64(len(content)), "text/plain")
	if err != nil {
		f.t.Fatal(err)
	}
	return o
}

func (f *engineFixture) text(key string) string {
	f.t.Helper()
	r, o, err := f.GetObject(f.t.Context(), key)
	if err != nil {
		f.t.Fatal(key, err)
	}
	defer r.Close()
	raw, err := io.ReadAll(r)
	if err != nil || int64(len(raw)) != o.Size {
		f.t.Fatal(key, err, len(raw), o)
	}
	return string(raw)
}

// settled checks that the providers hold exactly n files, all of them in use,
// and that no space stays reserved.
func (f *engineFixture) settled(n int64) {
	f.t.Helper()
	files := 0
	for _, list := range f.store.files {
		files += len(list)
	}
	pool := f.virtualEngine.pool
	rows := f.count("SELECT count(*) FROM virtual_blobs WHERE pool_id=$1", pool)
	stored := f.count("SELECT count(*) FROM virtual_blobs WHERE pool_id=$1 AND state='stored'", pool)
	placed := f.count("SELECT count(*) FROM virtual_placements WHERE pool_id=$1", pool)
	held := f.count("SELECT count(*) FROM storage_capacity_holds WHERE workspace_id=$1 AND finished_at IS NULL", f.ws)
	if int64(files) != n || rows != n || stored != n || placed != n || held != 0 {
		f.t.Fatalf("want %d files: provider %d, blobs %d, stored %d, placements %d, open holds %d", n, files, rows, stored, placed, held)
	}
}

// due lets the waiting time of all pending work pass.
func (f *engineFixture) due() {
	f.exec("UPDATE virtual_blobs SET retry_at=now()-interval '1 second' WHERE pool_id=$1 AND state<>'stored'", f.virtualEngine.pool)
}

func (f *engineFixture) removeDue() {
	f.t.Helper()
	f.due()
	ids, err := virtualIDs(f.db.Query("SELECT id FROM virtual_blobs WHERE pool_id=$1 AND state='deleting'", f.virtualEngine.pool))
	if err != nil {
		f.t.Fatal(err)
	}
	f.reap(f.t.Context(), ids)
}

func wantError(t *testing.T, err, want error) {
	t.Helper()
	if !errors.Is(err, want) {
		t.Fatalf("got %v, want %v", err, want)
	}
}
