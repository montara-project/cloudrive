package handlers

import (
	"context"
	"database/sql"
	"errors"
	"sync"
	"testing"

	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

type placeFixture struct {
	*capacityFixture
	pool uuid.UUID
}

func setupPlace(t *testing.T, policy string, members ...uuid.UUID) *placeFixture {
	f := &placeFixture{setupCapacity(t), uuid.New()}
	f.exec("INSERT INTO virtual_pools(id,workspace_id,name,policy) VALUES($1,$2,'pool',$3)", f.pool, f.ws, policy)
	t.Cleanup(func() {
		f.exec("DELETE FROM virtual_placements WHERE pool_id=$1", f.pool)
		f.exec("DELETE FROM virtual_pools WHERE id=$1", f.pool)
	})
	for i, id := range members {
		f.exec("INSERT INTO virtual_pool_members(pool_id,account_id,priority) VALUES($1,$2,$3)", f.pool, id, i)
	}
	return f
}

func (f *placeFixture) place(need virtualNeed) (uuid.UUID, error) {
	if need.ID == uuid.Nil {
		need.ID = uuid.New()
	}
	target, err := virtualPlace(f.t.Context(), f.app, f.ws, f.pool, need)
	return target.Account, err
}

func (f *placeFixture) want(got uuid.UUID, err error, want uuid.UUID, wantErr error) {
	f.t.Helper()
	if got != want || !errors.Is(err, wantErr) {
		f.t.Fatalf("got %v %v, want %v %v", got, err, want, wantErr)
	}
}

func (f *placeFixture) count(query string, args ...any) (n int64) {
	f.t.Helper()
	if err := f.db.QueryRow(query, args...).Scan(&n); err != nil {
		f.t.Fatal(err)
	}
	return n
}

func TestVirtualPlaceCapacityPostgres(t *testing.T) {
	f := setupPlace(t, "priority")
	f.exec("INSERT INTO virtual_pool_members(pool_id,account_id) VALUES($1,$2)", f.pool, f.owner)
	// 15 total - 6 used - 3 reserve leaves room for exactly three times 2 GB.
	ids, errs := make([]uuid.UUID, 8), make([]error, 8)
	var wg sync.WaitGroup
	for i := range ids {
		ids[i] = uuid.New()
		wg.Go(func() { _, errs[i] = f.place(virtualNeed{ID: ids[i], Bytes: 2 * gib}) })
	}
	wg.Wait()
	var kept []uuid.UUID
	for i, err := range errs {
		if err == nil {
			kept = append(kept, ids[i])
		} else if !errors.Is(err, ErrCapacityFull) || !errors.Is(err, connectors.ErrPoolStorageFull) {
			t.Fatal(err)
		}
	}
	if len(kept) != 3 || f.count("SELECT count(*) FROM virtual_placements WHERE pool_id=$1", f.pool) != 3 {
		t.Fatalf("%d of 3 fit: %v", len(kept), errs)
	}
	// Transfers and smart uploads see the same space.
	if _, err := f.gate.ReserveCapacity(t.Context(), CapacityHold{ID: uuid.New(), Workspace: f.ws, Account: f.owner, Bytes: 1}); !errors.Is(err, ErrCapacityFull) {
		t.Fatal(err)
	}
	if err := virtualRelease(t.Context(), f.app, kept[0]); err != nil {
		t.Fatal(err)
	}
	if err := virtualRelease(t.Context(), f.app, kept[0]); err != nil { // repeated
		t.Fatal(err)
	}
	got, err := f.place(virtualNeed{ID: kept[0], Bytes: 2 * gib})
	f.want(got, err, f.owner, nil)

	// A member can raise the reserve but not lower the default.
	f.exec("DELETE FROM storage_capacity_holds")
	f.exec("DELETE FROM virtual_placements WHERE pool_id=$1", f.pool)
	_, err = f.place(virtualNeed{Bytes: 6*gib + 1})
	f.want(uuid.Nil, err, uuid.Nil, ErrCapacityFull)
	f.exec("UPDATE virtual_pool_members SET reserve_bytes=$2 WHERE pool_id=$1", f.pool, 5*gib)
	_, err = f.place(virtualNeed{Bytes: 4*gib + 1})
	f.want(uuid.Nil, err, uuid.Nil, ErrCapacityFull)
	id := uuid.New()
	got, err = f.place(virtualNeed{ID: id, Bytes: 4 * gib})
	f.want(got, err, f.owner, nil)

	// Gmail grew into the promised space, then shrank again.
	confirm := func() error { return virtualConfirm(t.Context(), f.app, f.ws, f.pool, id) }
	f.google.set("owner", 7*gib)
	virtualReadings.Lock()
	delete(virtualReadings.byAccount, f.owner)
	virtualReadings.Unlock()
	f.want(uuid.Nil, confirm(), uuid.Nil, ErrCapacityFull)
	f.google.set("owner", 6*gib)
	f.want(uuid.Nil, confirm(), uuid.Nil, nil) // a cached reading that says full is read again
	if err := virtualWritten(t.Context(), f.app, id); err != nil {
		t.Fatal(err)
	}
	f.want(uuid.Nil, confirm(), uuid.Nil, ErrCapacityHoldGone)
	_, err = f.place(virtualNeed{ID: id, Bytes: 1})
	f.want(uuid.Nil, err, uuid.Nil, ErrCapacityHoldGone)
}

func TestVirtualPlaceMembersPostgres(t *testing.T) {
	f := setupPlace(t, "priority")
	for i, id := range []uuid.UUID{f.editor, f.alias, f.owner, f.solo} {
		f.exec("INSERT INTO virtual_pool_members(pool_id,account_id,priority) VALUES($1,$2,$3)", f.pool, id, i)
	}
	f.google.set("editor", gib)
	need := func(tried ...uuid.UUID) virtualNeed { return virtualNeed{Bytes: gib, Tried: tried} }
	got, err := f.place(need())
	f.want(got, err, f.editor, nil)
	got, err = f.place(need(f.editor)) // the alias is the same Google user
	f.want(got, err, f.owner, nil)
	got, err = f.place(need(f.editor, f.owner))
	f.want(got, err, f.solo, nil)
	_, err = f.place(need(f.editor, f.owner, f.solo))
	f.want(uuid.Nil, err, uuid.Nil, ErrCapacityFull)

	// The limit counts this pool's bytes, also after they were written.
	f.exec("UPDATE virtual_pool_members SET limit_bytes=$2 WHERE pool_id=$1 AND account_id=$3", f.pool, 3*gib, f.editor)
	id := uuid.New()
	got, err = f.place(virtualNeed{ID: id, Bytes: 2 * gib})
	f.want(got, err, f.editor, nil)
	if err := virtualWritten(t.Context(), f.app, id); err != nil {
		t.Fatal(err)
	}
	use, err := virtualMembers(t.Context(), f.app, f.ws, f.pool)
	if err != nil || len(use) != 4 || use[0].Used != 3*gib || *use[0].Free != 0 || use[0].Status != "ok" || use[1].Used != 0 || *use[1].Free == 0 {
		t.Fatalf("%+v %v", use, err)
	}
	got, err = f.place(need()) // the alias has its own limit
	f.want(got, err, f.alias, nil)

	// One account only, and the same ID never moves.
	id = uuid.New()
	_, err = f.place(virtualNeed{ID: id, Bytes: 1, Account: f.editor})
	f.want(uuid.Nil, err, uuid.Nil, ErrCapacityFull)
	got, err = f.place(virtualNeed{ID: id, Bytes: 1})
	f.want(got, err, f.alias, nil)
	f.exec("UPDATE virtual_pool_members SET priority=0 WHERE pool_id=$1", f.pool)
	got, err = f.place(virtualNeed{ID: id, Bytes: 5})
	f.want(got, err, f.alias, nil)
	_, err = f.place(virtualNeed{ID: id, Bytes: 5, Account: f.solo})
	f.want(uuid.Nil, err, uuid.Nil, ErrCapacityHoldGone)
	if n := f.count("SELECT bytes FROM virtual_placements WHERE id=$1", id); n != 5 {
		t.Fatal(n)
	}

	// A failing Save leaves nothing behind.
	broken := errors.New("broken")
	id = uuid.New()
	_, err = f.place(virtualNeed{ID: id, Bytes: 1, Save: func(_ context.Context, _ *sql.Tx, target virtualTarget) error {
		if target.Conn == nil || target.Owner == "" || target.Identity == "" || target.Epoch == uuid.Nil {
			t.Errorf("%+v", target)
		}
		return broken
	}})
	f.want(uuid.Nil, err, uuid.Nil, broken)
	if f.count("SELECT count(*) FROM virtual_placements WHERE id=$1", id)+f.count("SELECT count(*) FROM storage_capacity_holds WHERE id=$1", id) != 0 {
		t.Fatal("placement survived a failed save")
	}

	_, err = virtualPlace(t.Context(), f.app, f.other, f.pool, virtualNeed{ID: uuid.New(), Bytes: 1})
	f.want(uuid.Nil, err, uuid.Nil, apperr.ErrNotFound)
	if _, err = virtualOpen(t.Context(), f.app, f.other, f.owner); !errors.Is(err, connectors.ErrPoolUnavailable) {
		t.Fatal(err)
	}
	f.exec("UPDATE storage_accounts SET status='revoked' WHERE id<>$1 AND workspace_id=$2", f.owner, f.ws)
	got, err = f.place(need())
	f.want(got, err, f.owner, nil)
	f.exec("UPDATE storage_accounts SET category_epoch=gen_random_uuid() WHERE id=$1", f.owner) // drops the cached reading
	f.google.fail = 500
	_, err = f.place(need())
	f.want(uuid.Nil, err, uuid.Nil, connectors.ErrPoolUnavailable)
}

func TestVirtualPlaceRotationPostgres(t *testing.T) {
	f := setupPlace(t, "round_robin")
	f.google.set("editor", gib)
	f.exec("INSERT INTO virtual_pool_members(pool_id,account_id,priority) VALUES($1,$2,1),($1,$3,2),($1,$4,3)", f.pool, f.owner, f.editor, f.solo)
	var mu sync.Mutex
	hits := map[uuid.UUID]int{}
	var wg sync.WaitGroup
	for range 12 {
		wg.Go(func() {
			id, err := f.place(virtualNeed{Bytes: mib})
			mu.Lock()
			defer mu.Unlock()
			if hits[id]++; err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	if hits[f.owner] != 4 || hits[f.editor] != 4 || hits[f.solo] != 4 {
		t.Fatal(hits)
	}
	if _, err := f.place(virtualNeed{Bytes: mib, Account: f.solo}); err != nil { // does not move the turn
		t.Fatal(err)
	}
	for _, want := range []uuid.UUID{f.owner, f.editor, f.solo, f.owner} {
		got, err := f.place(virtualNeed{Bytes: mib})
		f.want(got, err, want, nil)
	}
}
