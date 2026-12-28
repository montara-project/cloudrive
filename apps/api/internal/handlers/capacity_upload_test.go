package handlers

import (
	"sync"
	"sync/atomic"
	"testing"

	"github.com/google/uuid"
)

func (f *uploadFixture) reserve(account uuid.UUID, bytes int64) {
	f.exec("INSERT INTO storage_capacity_accounts(account_id,reserve_bytes) VALUES($1,$2) ON CONFLICT(account_id) DO UPDATE SET reserve_bytes=excluded.reserve_bytes", account, bytes)
}

func TestPoolUploadReservePostgres(t *testing.T) {
	data := randomBytes(mib + 9)
	t.Run("default reserve", func(t *testing.T) {
		f := setupUploads(t)
		f.exec("DELETE FROM storage_capacity_accounts")
		f.drive.users[f.owner].q, f.drive.users[f.editor].q = known(15*gib, 3*gib+mib), known(15*gib, 3*gib)
		if u := f.start(uuid.New(), "large", mib+1); u.code != "no_capacity" {
			t.Fatalf("%+v", u)
		}
		if u := f.start(uuid.New(), "small", mib); u.status != 201 || *u.Account != f.owner {
			t.Fatalf("%+v", u)
		}
	})
	t.Run("most room above the reserve", func(t *testing.T) {
		f := setupUploads(t)
		f.reserve(f.editor, 80*mib) // 90 free, 10 usable. The owner has 40.
		if u := f.start(uuid.New(), "x", 5); *u.Account != f.owner {
			t.Fatalf("%+v", u)
		}
	})
	t.Run("counts other writes", func(t *testing.T) {
		f := setupUploads(t)
		f.exec(`INSERT INTO storage_capacity_holds(id,workspace_id,account_id,identity,bytes,expires_at) VALUES(gen_random_uuid(),$1,$2,'editor',$3,now()+interval '1 hour')`, f.ws, f.editor, 60*mib)
		if u := f.start(uuid.New(), "x", 5); *u.Account != f.owner {
			t.Fatalf("%+v", u)
		}
	})
	t.Run("space used before the last byte", func(t *testing.T) {
		f := setupUploads(t)
		f.reserve(f.editor, 10*mib)
		u := f.chunk(f.start(uuid.New(), "file.bin", len(data)).ID, data, 0)
		f.drive.users[f.editor].q = known(200*mib, 11*mib) // the file fits on the drive, but not above the reserve
		f.check(f.send(u, data), "completed", "", f.owner, 1, "started,failover:quota,started,completed")
	})
	t.Run("one of two at the last byte", func(t *testing.T) {
		f := setupUploads(t)
		f.reserve(f.owner, 1000*mib)
		views := []uploadView{f.start(uuid.New(), "a", len(data)), f.start(uuid.New(), "b", len(data))}
		for i := range views {
			views[i] = f.chunk(views[i].ID, data, 0)
		}
		f.drive.users[f.editor].q = known(200*mib, int64(len(data))+5)
		// The fake usage never grows, so both must read it before either ends.
		var calls atomic.Int32
		both := make(chan struct{})
		f.drive.hook = func(account uuid.UUID, _ string) {
			if account != f.editor {
				return
			}
			if calls.Add(1) == 2 {
				close(both)
			}
			<-both
		}
		var wg sync.WaitGroup
		for i := range views {
			wg.Go(func() { views[i] = f.chunk(views[i].ID, data, mib) })
		}
		wg.Wait()
		if len(f.google.files) != 1 || views[0].State != "completed" || views[1].Reason != "no_capacity" {
			t.Fatalf("%d files, %+v", len(f.google.files), views)
		}
	})
	t.Run("idle upload fits again before it resumes", func(t *testing.T) {
		f := setupUploads(t)
		big := randomBytes(3 * mib)
		u := f.chunk(f.start(uuid.New(), "idle", len(big)).ID, big, 0)
		f.exec("UPDATE storage_pool_uploads SET updated_at=now()-interval '2 hours' WHERE id=$1", u.ID)
		rival := f.start(uuid.New(), "rival", 88*mib) // needs the space of the idle upload
		if rival.status != 201 || *rival.Account != f.editor {
			t.Fatalf("%+v", rival)
		}
		if u = f.chunk(u.ID, big, mib); u.Failovers != 1 || *u.Account != f.owner || u.Offset != 0 {
			t.Fatalf("%+v", u)
		}
		f.check(f.send(u, big), "completed", "", f.owner, 1, "started,failover:quota,started,completed")
	})
}
