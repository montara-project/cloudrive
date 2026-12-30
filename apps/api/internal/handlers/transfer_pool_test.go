package handlers

import (
	"context"
	"testing"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// poolConn only has to look like a pool: fakeMover does the storage work and
// keeps pool files under the empty account.
type poolConn struct{ connectors.MoverPool }

// virtualTransfer makes a pool and counts who opened it.
func (f *transferFixture) virtualTransfer() (pool uuid.UUID, actors map[uuid.UUID]int) {
	f.t.Helper()
	if err := f.app.DB.QueryRow(`INSERT INTO virtual_pools(workspace_id,name) VALUES($1,'Team pool') RETURNING id`, f.ws).Scan(&pool); err != nil {
		f.t.Fatal(err)
	}
	f.t.Cleanup(func() { f.app.DB.Exec(`DELETE FROM virtual_pools WHERE id=$1`, pool) })
	actors = map[uuid.UUID]int{}
	old := transferPools
	f.t.Cleanup(func() { transferPools = old })
	open := func(ctx context.Context, _ *app.Application, ws, id uuid.UUID) (connectors.Connector, error) {
		if ws != f.ws {
			return nil, apperr.ErrNotFound
		}
		f.m.mu.Lock()
		defer f.m.mu.Unlock()
		user, _ := ctx.Value(storageActorKey{}).(uuid.UUID)
		actors[user]++
		return poolConn{}, nil
	}
	transferPools = map[string]transferPoolOpener{transferVirtualPool: open, transferSharedPool: open}
	return pool, actors
}

func TestTransferIntoPool(t *testing.T) {
	f := setupTransfer(t)
	pool, actors := f.virtualTransfer()
	f.holds.free = 0 // the pool reserves its own space
	top := f.tree()
	f.m.add(f.src, top, "Empty", "", true)
	f.m.add(uuid.Nil, "", "Other.txt", "old", false)
	f.worker()
	body := f.body("move", top)
	body["destination"] = fiber.Map{"account_id": nil, "virtual_pool_id": pool}
	j := f.create(body)
	f.http("POST", "", body, 200, nil) // replay
	d := j.Destination
	if d.VirtualPoolID == nil || *d.VirtualPoolID != pool || d.AccountID != nil || d.SharedPoolID != nil || d.Provider != "virtual_pool" || d.Name != "Team pool" {
		t.Fatalf("destination %+v", d)
	}
	f.approve(j.ID)
	j = f.wait(j.ID, "completed")
	eq(t, "pool", f.live(uuid.Nil), "Other.txt=old Top/ Top/Empty/ Top/Sub/ Top/Sub/b.txt=bbb Top/a.txt=aa")
	eq(t, "source keeps the empty folder", f.live(f.src), "Top/ Top/Empty/")
	if j.DestFree != nil || len(f.holds.held) != 0 || len(actors) != 1 || actors[uuid.Nil] != 0 {
		t.Fatal(j.DestFree, f.holds.held, actors)
	}

	f.http("POST", "/"+j.ID.String()+"/undo", fiber.Map{"idempotency_key": uuid.New(), "confirm_restore": true}, 200, nil)
	for f.live(f.src) != "Top/ Top/Empty/ Top/Sub/ Top/Sub/b.txt=bbb Top/a.txt=aa" {
		f.wait(j.ID, "completed")
	}
	eq(t, "copies stay", f.live(uuid.Nil), "Other.txt=old Top/ Top/Empty/ Top/Sub/ Top/Sub/b.txt=bbb Top/a.txt=aa")
}

func TestTransferPoolInput(t *testing.T) {
	f := setupTransfer(t)
	pool, _ := f.virtualTransfer()
	file := f.m.add(f.src, "", "a.txt", "aa", false)
	f.m.add(uuid.Nil, "", "a.txt", "old", false)
	for name, c := range map[string]struct {
		dest fiber.Map
		want int
	}{
		"two":     {fiber.Map{"account_id": f.dst, "virtual_pool_id": pool}, 400},
		"none":    {fiber.Map{}, 400},
		"id":      {fiber.Map{"virtual_pool_id": pool, "id": "x"}, 400},
		"unknown": {fiber.Map{"virtual_pool_id": uuid.New()}, 404},
		"kind":    {fiber.Map{"shared_pool_id": pool}, 404},
	} {
		body := f.body("copy", file)
		body["destination"] = c.dest
		t.Log(name)
		f.http("POST", "", body, c.want, nil)
	}
	body := f.body("copy", file)
	body["destination"] = fiber.Map{"virtual_pool_id": pool}
	f.httpIn(f.other, "POST", "", body, 404, nil)

	var page struct{ Items []transferNodeView }
	f.http("GET", "/browse?virtual_pool_id="+pool.String(), nil, 200, &page)
	eq(t, "browse", len(page.Items), 1)
	f.http("GET", "/browse?virtual_pool_id="+pool.String()+"&account_id="+f.src.String(), nil, 400, nil)
	f.httpIn(f.other, "GET", "/browse?virtual_pool_id="+pool.String(), nil, 404, nil)
	var diff struct{ Entries []transferDiff }
	f.http("POST", "/compare", fiber.Map{"left": fiber.Map{"account_id": f.src}, "right": fiber.Map{"virtual_pool_id": pool}}, 200, &diff)
	eq(t, "compare", len(diff.Entries), 1)

	// The taken name is a conflict, and skipping it changes nothing.
	f.worker()
	body["file_conflict"] = "skip"
	j := f.create(body)
	j = f.wait(j.ID, "review")
	eq(t, "conflicts", j.Conflicts, int64(1))
	eq(t, "pool", f.live(uuid.Nil), "a.txt=old")
}

// Deleting the pool while a copy runs stops the move before the trash step.
func TestTransferPoolDeleted(t *testing.T) {
	f := setupTransfer(t)
	pool, _ := f.virtualTransfer()
	file := f.m.add(f.src, "", "a.txt", "aa", false)
	f.m.before = func(op, _ string, _ *transferFile) error {
		if op == "copied" {
			_, err := f.app.DB.Exec(`DELETE FROM virtual_pools WHERE id=$1`, pool)
			return err
		}
		return nil
	}
	f.worker()
	body := f.body("move", file)
	body["destination"] = fiber.Map{"virtual_pool_id": pool}
	j := f.create(body)
	f.approve(j.ID)
	j = f.wait(j.ID, "failed")
	eq(t, "reason", j.Reason, "account_changed")
	eq(t, "source", f.live(f.src), "a.txt=aa")
	if j.Destination.VirtualPoolID != nil || j.Destination.Provider != "virtual_pool" {
		t.Fatalf("%+v", j.Destination)
	}
}
