package handlers

import (
	"context"
	"errors"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const undoSource = "Top/ Top/Sub/ Top/Sub/b.txt=bbb Top/a.txt=aa"

func undoBody() fiber.Map { return fiber.Map{"idempotency_key": uuid.New(), "confirm_restore": true} }

func (f *transferFixture) undo(id uuid.UUID, body fiber.Map, want int) (j TransferJob) {
	f.t.Helper()
	if want == 200 {
		f.http("POST", "/"+id.String()+"/undo", body, want, &j)
	} else {
		f.http("POST", "/"+id.String()+"/undo", body, want, nil)
	}
	return j
}

func (f *transferFixture) undone(id uuid.UUID, want string) (j TransferJob) {
	f.t.Helper()
	for end := time.Now().Add(15 * time.Second); time.Now().Before(end); time.Sleep(20 * time.Millisecond) {
		j = TransferJob{}
		if f.http("GET", "/"+id.String(), nil, 200, &j); j.Undo != nil && j.Undo.FinishedAt != nil {
			eq(f.t, "undo", j.Undo.Status, want)
			return j
		}
	}
	f.t.Fatalf("undo did not finish: %+v", j.Undo)
	return j
}

func (f *transferFixture) moved(want string, ids ...string) TransferJob {
	f.t.Helper()
	j := f.create(f.body("move", ids...))
	f.approve(j.ID)
	return f.wait(j.ID, want)
}

func can(j TransferJob, action string) bool {
	return strings.Contains(" "+strings.Join(j.Actions, " ")+" ", " "+action+" ")
}

func TestTransferUndo(t *testing.T) {
	f := setupTransfer(t)
	top := f.tree()
	stop := f.worker()
	j := f.moved("completed", top)
	copies := f.live(f.dst)
	eq(t, "source", f.live(f.src), "")
	eq(t, "available", j.UndoAvailable, int64(4))
	eq(t, "offered", can(j, "undo"), true)
	eq(t, "items", len(f.items(j.ID, "undo_available")), 4)
	path := "/" + j.ID.String() + "/undo"
	var sealed string
	if err := f.db.QueryRow("SELECT string_agg(proof,' ') FROM storage_transfer_items WHERE job_id=$1", j.ID).Scan(&sealed); err != nil || sealed == "" || strings.Contains(sealed, "done:") {
		t.Fatal("proof must be stored sealed", sealed, err)
	}
	f.http("POST", path, fiber.Map{"idempotency_key": uuid.New()}, 400, nil)
	f.http("POST", path, fiber.Map{"confirm_restore": true}, 400, nil)
	f.http("POST", path+"?outsider=1", undoBody(), 403, nil)
	f.httpIn(f.other, "POST", path, undoBody(), 404, nil)
	eq(t, "nothing restored by refused calls", f.live(f.src), "")

	// Nothing runs yet: a double click is one undo, another key is refused.
	stop()
	body := undoBody()
	var calls sync.WaitGroup
	for range 5 {
		calls.Go(func() { f.undo(j.ID, body, 200) })
	}
	calls.Wait()
	queued := f.undo(j.ID, body, 200)
	eq(t, "queued", queued.Undo.Status, "queued")
	eq(t, "not offered twice", can(queued, "undo"), false)
	f.undo(j.ID, undoBody(), 409)
	eq(t, "pending", f.items(j.ID, "all")[0].Undo, "pending")

	f.worker()
	done := f.undone(j.ID, "completed")
	eq(t, "restored", f.live(f.src), undoSource)
	eq(t, "copies stay", f.live(f.dst), copies)
	eq(t, "count", done.Undo.Done, int64(4))
	eq(t, "left", done.UndoAvailable, int64(0))
	eq(t, "status of the move", done.Status, "completed")
	eq(t, "restored items", len(f.items(j.ID, "restored")), 4)
	f.undo(j.ID, body, 200) // a late replay
	f.undo(j.ID, undoBody(), 409)
	var list struct{ Jobs []TransferJob }
	f.http("GET", "", nil, 200, &list)
	eq(t, "history", len(list.Jobs), 1)
	var jobs int
	if err := f.db.QueryRow("SELECT count(*) FROM storage_transfer_jobs").Scan(&jobs); err != nil || jobs != 2 {
		t.Fatal("one undo", jobs, err)
	}
	// A key belongs to one request, and a copy has nothing to undo.
	other := f.moved("completed", f.m.add(f.src, "", "c.txt", "c", false))
	f.undo(other.ID, body, 409)
	plain := f.create(f.body("copy", top))
	f.wait(plain.ID, "review")
	f.undo(plain.ID, undoBody(), 409)
}

// What cannot be restored safely stays as it is, and a second undo continues.
func TestTransferUndoPartial(t *testing.T) {
	f := setupTransfer(t)
	top := f.tree()
	extra := f.m.add(f.src, "", "c.txt", "c", false)
	f.worker()
	j := f.moved("completed", top, extra)
	taken := f.m.add(f.src, "", "Top", "", true)
	j = f.undo(j.ID, undoBody(), 200)
	j = f.undone(j.ID, "completed_with_errors")
	eq(t, "only the free name", f.live(f.src), "Top/ c.txt=c")
	eq(t, "failed", j.Undo.Failed, int64(4))
	bad := f.items(j.ID, "undo_failed")
	eq(t, "reasons", bad[0].UndoReason+" "+bad[1].UndoReason+" "+bad[1].Undo, "collision parent failed")
	eq(t, "no retry after a restore", can(j, "retry"), false)
	eq(t, "undo again", can(j, "undo"), true)
	f.m.trash(transferRef{ID: taken})
	f.m.trash(transferRef{ID: extra}) // the person trashed it again: not ours anymore
	f.undo(j.ID, undoBody(), 200)
	j = f.undone(j.ID, "completed")
	eq(t, "rest", f.live(f.src), undoSource)
	eq(t, "second run", j.Undo.Total, int64(4))
}

func TestTransferUndoReauthorizes(t *testing.T) {
	f := setupTransfer(t)
	f.worker()
	id := f.m.add(f.src, "", "a.txt", "aa", false)
	j := f.moved("completed", id)
	f.m.before = func(op, _ string, _ *transferFile) error {
		if op == "restore" {
			f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
		}
		return nil
	}
	f.undo(j.ID, undoBody(), 200)
	var status, reason string
	for end := time.Now().Add(10 * time.Second); status != "failed" && time.Now().Before(end); time.Sleep(20 * time.Millisecond) {
		if err := f.db.QueryRow("SELECT status,reason FROM storage_transfer_jobs WHERE undo_of=$1", j.ID).Scan(&status, &reason); err != nil {
			t.Fatal(err)
		}
	}
	eq(t, "undo", status+" "+reason, "failed denied")
	eq(t, "source", f.live(f.src), "")
	f.m.before = nil
	f.http("POST", "/"+j.ID.String()+"/undo", undoBody(), 403, nil)
	f.exec("UPDATE organization_members SET role='owner' WHERE organization_id=$1 AND user_id=$2", f.org, f.uid)

	// A reconfigured source may point elsewhere. A lost destination does not matter.
	f.exec("UPDATE storage_accounts SET deleted_at=now() WHERE id=$1", f.dst)
	var epoch uuid.UUID
	if err := f.db.QueryRow("SELECT category_epoch FROM storage_accounts WHERE id=$1", f.src).Scan(&epoch); err != nil {
		t.Fatal(err)
	}
	f.exec("UPDATE storage_transfer_jobs SET source_epoch=$2 WHERE id=$1", j.ID, uuid.New())
	f.http("GET", "/"+j.ID.String(), nil, 200, &j)
	eq(t, "offered for another account", can(j, "undo"), false)
	f.undo(j.ID, undoBody(), 409)
	f.exec("UPDATE storage_transfer_jobs SET source_epoch=$2 WHERE id=$1", j.ID, epoch)
	f.undo(j.ID, undoBody(), 200)
	f.undone(j.ID, "completed")
	eq(t, "restored", f.live(f.src), "a.txt=aa")
}

func TestTransferUndoRestart(t *testing.T) {
	f := setupTransfer(t)
	id := f.m.add(f.src, "", "a.txt", "aa", false)
	stop := f.worker()
	j := f.moved("completed", id)
	hit := make(chan struct{})
	var once atomic.Bool
	f.m.before = func(op, _ string, _ *transferFile) error {
		if op == "restored" && once.CompareAndSwap(false, true) {
			close(hit)
			return context.Canceled // restored, but never recorded
		}
		return nil
	}
	f.undo(j.ID, undoBody(), 200)
	<-hit
	stop()
	f.worker()
	f.undone(j.ID, "completed")
	eq(t, "source", f.live(f.src), "a.txt=aa")
}

// A lost answer keeps its proof and is settled by the next attempt. A source
// that is gone without a proof is never reported as moved.
func TestTransferUnconfirmed(t *testing.T) {
	f := setupTransfer(t)
	f.worker()
	lost := f.m.add(f.src, "", "lost", "1", false)
	var once atomic.Bool
	f.m.before = func(op, _ string, _ *transferFile) error {
		if op == "trashed" && once.CompareAndSwap(false, true) {
			return errors.New("no answer")
		}
		return nil
	}
	eq(t, "lost answer", f.moved("completed", lost).UndoAvailable, int64(1))

	for name, missing := range map[string]bool{"nil without proof": false, "missing": true} {
		top := f.m.add(f.src, "", name, "", true)
		gone := f.m.add(f.src, top, "gone", "2", false)
		f.m.before = func(op, _ string, file *transferFile) error {
			if op == "trash" { // somebody else removed it
				f.m.trash(transferRef{ID: gone})
				if missing {
					return connectors.ErrMissing
				}
			}
			return nil
		}
		j := f.moved("completed_with_errors", top)
		bad := f.items(j.ID, "failed")
		eq(t, name, bad[0].Name+" "+bad[0].Reason, "gone unconfirmed")
		eq(t, "not counted as done", j.FilesDone, int64(0))
		eq(t, "not offered", can(j, "undo"), false)
		eq(t, "folder kept", f.live(f.src), name+"/")
		f.m.trash(transferRef{ID: top})
	}

	// The provider never answers clearly: failed, but it can be undone.
	f.m.before = func(op, _ string, file *transferFile) error {
		if op == "trash" && len(file.Proof) > 0 || op == "trashed" {
			return errors.New("no answer")
		}
		return nil
	}
	j := f.moved("completed_with_errors", f.m.add(f.src, "", "unclear", "3", false))
	eq(t, "reason", f.items(j.ID, "failed")[0].Reason, "unconfirmed")
	eq(t, "retry and undo", can(j, "retry") && can(j, "undo"), true)
	f.undo(j.ID, undoBody(), 200)
	f.undone(j.ID, "completed")
	eq(t, "restored", f.live(f.src), "unclear=3")
}

// Cancel in the middle of a trash step puts that source back.
func TestTransferCancelDuringTrash(t *testing.T) {
	for name, works := range map[string]bool{"put back": true, "no answer": false} {
		t.Run(name, func(t *testing.T) {
			f := setupTransfer(t)
			id := f.m.add(f.src, "", "a.txt", "aa", false)
			hidden := make(chan struct{})
			f.m.before = func(op, _ string, file *transferFile) error {
				if op == "trashed" {
					close(hidden)
					for file.Authorize(context.Background()) == nil {
						time.Sleep(10 * time.Millisecond)
					}
					return errTransferStopped
				}
				if op == "restore" && !works {
					return errors.New("no answer")
				}
				return nil
			}
			f.worker()
			j := f.create(f.body("move", id))
			f.approve(j.ID)
			<-hidden
			f.http("POST", "/"+j.ID.String()+"/cancel", nil, 200, nil)
			j = f.wait(j.ID, "canceled")
			eq(t, "undo still offered", can(j, "undo"), !works)
			want := "a.txt=aa"
			if !works {
				want = ""
			}
			eq(t, "source", f.live(f.src), want)
			eq(t, "copy", f.live(f.dst), "a.txt=aa")
		})
	}
}

// A restore writes to the source account, so nothing else may use it meanwhile.
func TestTransferUndoRunsAlone(t *testing.T) {
	f := setupTransfer(t)
	stop := f.worker()
	j := f.moved("completed", f.m.add(f.src, "", "a.txt", "aa", false))
	back := f.body("copy", f.m.add(f.dst, "", "x", "x", false))
	back["source_account_id"], back["destination"] = f.dst, fiber.Map{"account_id": f.src}
	into := f.create(back)
	f.approve(into.ID)
	f.wait(into.ID, "completed")
	stop()
	f.exec("UPDATE storage_transfer_jobs SET status='queued',finished_at=NULL,updated_at=now()-interval '1 hour' WHERE id=$1", into.ID)
	f.undo(j.ID, undoBody(), 200)
	center, _ := newTransferCenter(f.app)
	first, err := center.claim(t.Context())
	if err != nil || first == nil || first.ID != into.ID {
		t.Fatal(first, err)
	}
	if second, err := center.claim(t.Context()); second != nil || err != nil {
		t.Fatal("undo ran beside a transfer into its account", err)
	}
	f.exec("UPDATE storage_transfer_jobs SET lease=NULL,lease_until='-infinity',status='completed',finished_at=now() WHERE id=$1", into.ID)
	if second, err := center.claim(t.Context()); second == nil || err != nil || second.Operation != "restore" {
		t.Fatal(second, err)
	}
}

// A folder below one that waits for a retry must wait too. It has no place to
// go yet and would land in the account root.
func TestTransferFolderWaitsForParent(t *testing.T) {
	f := setupTransfer(t)
	top := f.tree()
	var once atomic.Bool
	f.m.before = func(op, name string, _ *transferFile) error {
		if op == "folder" && name == "Top" && once.CompareAndSwap(false, true) {
			return errors.New("no answer")
		}
		return nil
	}
	center, err := newTransferCenter(f.app)
	if err != nil {
		t.Fatal(err)
	}
	center.retry = func(int, string) time.Duration { return 300 * time.Millisecond }
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { defer close(done); center.work(ctx, 20*time.Millisecond) }()
	t.Cleanup(func() { cancel(); <-done })
	j := f.create(f.body("copy", top))
	f.approve(j.ID)
	f.wait(j.ID, "completed")
	eq(t, "destination", f.live(f.dst), undoSource)
}
