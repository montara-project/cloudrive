package handlers

import (
	"context"
	"errors"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func eq(t *testing.T, what string, got, want any) {
	t.Helper()
	if got != want {
		t.Fatalf("%s: got %v want %v", what, got, want)
	}
}

func (f *transferFixture) tree() string {
	top := f.m.add(f.src, "", "Top", "", true)
	f.m.add(f.src, top, "a.txt", "aa", false)
	sub := f.m.add(f.src, top, "Sub", "", true)
	f.m.add(f.src, sub, "b.txt", "bbb", false)
	return top
}

func TestTransferPlan(t *testing.T) {
	file := func(n string) transferNode { return transferNode{Name: n, Ref: transferRef{ID: n}} }
	dir := func(n string) transferNode { d := file(n); d.Folder = true; return d }
	got := ""
	for _, p := range planTransfer([]transferNode{file("a.txt"), file("a.txt"), file("a (1).txt"), dir("D"), dir("D"), file("D"), dir("x.y"), file("new")},
		[]transferNode{file("a.txt"), dir("D"), file("x.y")}, "rename", "merge") {
		got += p.conflict + ":" + p.action + ":" + p.target + " "
	}
	eq(t, "plan", got, "file:rename:a (2).txt file:rename:a (3).txt :copy:a (1).txt folder:merge:D (1) duplicate:ask:D (2) duplicate:rename:D (3) type:ask:x.y (1) :copy:new ")
}

func TestTransferLimit(t *testing.T) {
	var l transferLimit
	bps := int64(100000)
	l.set(&bps)
	start := time.Now()
	for range 4 {
		if err := l.wait(t.Context(), 5000); err != nil {
			t.Fatal(err)
		}
	}
	if d := time.Since(start); d < 190*time.Millisecond {
		t.Fatal("not limited", d)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if l.wait(ctx, 1<<20) == nil {
		t.Fatal("a pause must interrupt the wait")
	}
}

func TestTransferDiff(t *testing.T) {
	n := func(name, sum string) transferNode { return transferNode{Name: name, Checksum: sum} }
	got := ""
	for _, d := range diffTransfers([]transferNode{n("a", "1"), n("b", "1"), n("c", "1"), n("d", "1"), n("d", "2")}, []transferNode{n("a", "1"), n("b", "2"), n("d", "1"), n("e", "1")}, false, (&fakeMover{}).Compare) {
		got += d.Name + ":" + d.Status + " "
	}
	eq(t, "diff", got, "a:same b:different c:left_only d:unknown d:unknown e:right_only ")
}

func TestTransferCopyWithConflicts(t *testing.T) {
	f := setupTransfer(t)
	top := f.tree()
	there := f.m.add(f.dst, "", "Top", "", true)
	f.m.add(f.dst, there, "a.txt", "old", false)
	f.worker()
	body := f.body("copy", top)
	j := f.create(body)
	f.http("POST", "", body, 200, nil) // replay
	body["operation"] = "move"
	f.http("POST", "", body, 409, nil)
	j = f.wait(j.ID, "review")
	eq(t, "writes before approval", f.m.writes, 0)
	eq(t, "open", j.OpenConflicts, int64(2))
	path := "/" + j.ID.String()
	f.http("POST", path+"/approve", fiber.Map{"plan": j.Plan}, 409, nil)
	f.http("GET", path+"?outsider=1", nil, 403, nil)
	f.httpIn(f.other, "GET", path, nil, 404, nil)

	c := f.items(j.ID, "conflicts")
	eq(t, "conflicts", len(c), 2)
	resolve := func(plan string, want int, choices ...fiber.Map) {
		t.Helper()
		f.http("POST", path+"/resolve", fiber.Map{"plan": plan, "items": choices}, want, &j)
	}
	resolve(j.Plan, 400, fiber.Map{"id": c[1].ID, "action": "merge"}) // a file
	resolve(j.Plan, 400, fiber.Map{"id": c[1].ID, "action": "rename", "name": "../x"})
	stale := j.Plan
	// Renaming the folder removes the conflict below it, merging restores it.
	resolve(j.Plan, 200, fiber.Map{"id": c[0].ID, "action": "rename"})
	eq(t, "open after rename", j.OpenConflicts, int64(0))
	resolve(stale, 409, fiber.Map{"id": c[0].ID, "action": "merge"})
	resolve(j.Plan, 200, fiber.Map{"id": c[0].ID, "action": "skip"})
	eq(t, "nothing left", j.FilesTotal+j.FoldersTotal, int64(0))
	resolve(j.Plan, 200, fiber.Map{"id": c[0].ID, "action": "merge"})
	eq(t, "open after merge", j.OpenConflicts, int64(1))
	resolve(j.Plan, 200, fiber.Map{"id": c[1].ID, "action": "rename"})
	f.approve(j.ID)
	j = f.wait(j.ID, "completed")
	eq(t, "destination", f.live(f.dst), "Top/ Top/Sub/ Top/Sub/b.txt=bbb Top/a (1).txt=aa Top/a.txt=old")
	eq(t, "source", f.live(f.src), "Top/ Top/Sub/ Top/Sub/b.txt=bbb Top/a.txt=aa")
	eq(t, "bytes", j.BytesDone, int64(5))
	eq(t, "holds", len(f.holds.held), 0)
	eq(t, "finished", len(f.items(j.ID, "done")), 4)
}

func TestTransferMoveKeepsWhatFailed(t *testing.T) {
	f := setupTransfer(t)
	top := f.tree()
	broken := true
	f.m.before = func(op, name string, _ *transferFile) error {
		if op == "copy" && name == "b.txt" && broken {
			return connectors.ErrTransferChanged
		}
		return nil
	}
	f.worker()
	j := f.create(f.body("move", top))
	j = f.wait(j.ID, "review")
	f.http("POST", "/"+j.ID.String()+"/approve", fiber.Map{"plan": j.Plan}, 400, nil) // no confirm_move
	f.approve(j.ID)
	j = f.wait(j.ID, "completed_with_errors")
	eq(t, "source keeps the failed file and its folders", f.live(f.src), "Top/ Top/Sub/ Top/Sub/b.txt=bbb")
	if j.Failed != 1 {
		t.Fatalf("%+v", f.items(j.ID, "failed"))
	}
	broken = false
	f.http("POST", "/"+j.ID.String()+"/retry", fiber.Map{}, 200, nil)
	f.wait(j.ID, "completed")
	eq(t, "source", f.live(f.src), "")
	eq(t, "destination", f.live(f.dst), "Top/ Top/Sub/ Top/Sub/b.txt=bbb Top/a.txt=aa")
}

// A worker that dies after the copy, or between record and trash, must
// neither copy again nor lose the source.
func TestTransferRestart(t *testing.T) {
	for _, at := range []string{"copied", "trash"} {
		t.Run(at, func(t *testing.T) {
			f := setupTransfer(t)
			id := f.m.add(f.src, "", "a.txt", "aa", false)
			hit := make(chan struct{})
			var once atomic.Bool
			f.m.before = func(op, _ string, file *transferFile) error {
				if op == "trash" { // the copy must already be on record
					var created bool
					if err := f.db.QueryRow("SELECT created FROM storage_transfer_items WHERE item_key=$1", file.Key).Scan(&created); err != nil || !created {
						t.Error("trash before the copy was recorded", err)
					}
				}
				if op == at && once.CompareAndSwap(false, true) {
					close(hit)
					return context.Canceled
				}
				return nil
			}
			stop := f.worker()
			j := f.create(f.body("move", id))
			f.approve(j.ID)
			<-hit
			stop()
			eq(t, "source kept", f.live(f.src), "a.txt=aa")
			f.worker()
			f.wait(j.ID, "completed")
			eq(t, "source", f.live(f.src), "")
			eq(t, "destination", f.live(f.dst), "a.txt=aa")
			eq(t, "writes", f.m.writes, 1)
			var left int
			if err := f.db.QueryRow("SELECT count(*) FROM storage_transfer_items WHERE job_id=$1 AND checkpoint<>''", j.ID).Scan(&left); err != nil || left != 0 {
				t.Fatal("finished items keep no upload session", left, err)
			}
		})
	}
}

func TestTransferPauseResumeCancel(t *testing.T) {
	f := setupTransfer(t)
	id := f.m.add(f.src, "", "a.txt", "aa", false)
	started := make(chan string, 8)
	var free atomic.Bool
	f.m.before = func(op, _ string, file *transferFile) error {
		if op != "copy" || free.Load() {
			return nil
		}
		started <- string(file.Checkpoint)
		if err := file.Save(context.Background(), []byte("secret-session"), 1); err != nil {
			return err
		}
		for file.Authorize(context.Background()) == nil {
			time.Sleep(10 * time.Millisecond)
		}
		return errTransferStopped
	}
	f.worker()
	run := func() (uuid.UUID, string) {
		j := f.create(f.body("move", id))
		f.approve(j.ID)
		eq(t, "first checkpoint", <-started, "")
		return j.ID, "/" + j.ID.String()
	}
	job, path := run()
	f.http("PATCH", path, fiber.Map{"bandwidth_bps": 1}, 400, nil)
	f.http("PATCH", path, fiber.Map{"bandwidth_bps": 1 << 20}, 200, nil)
	f.http("POST", path+"/pause", nil, 200, nil)
	f.http("POST", path+"/pause", nil, 409, nil)
	var sealed string
	if err := f.db.QueryRow("SELECT checkpoint FROM storage_transfer_items WHERE job_id=$1", job).Scan(&sealed); err != nil || sealed == "" || strings.Contains(sealed, "secret") {
		t.Fatal("checkpoint must be stored sealed", sealed, err)
	}
	f.http("POST", path+"/resume", nil, 200, nil)
	eq(t, "resumed from", <-started, "secret-session")
	f.http("POST", path+"/cancel", nil, 200, nil)
	f.wait(job, "canceled")
	eq(t, "session closed", len(f.m.abandon), 1)
	eq(t, "abandoned", string(f.m.abandon[0]), "secret-session")
	eq(t, "source", f.live(f.src), "a.txt=aa")
	eq(t, "destination", f.live(f.dst), "")
	eq(t, "item", f.items(job, "skipped")[0].Reason, "canceled")
}

func TestTransferReauthorizes(t *testing.T) {
	for name, c := range map[string]struct{ sql, reason string }{
		"demoted":  {"UPDATE organization_members SET role='member' WHERE organization_id=$1", "denied"},
		"settings": {`UPDATE storage_accounts SET settings='{"root_folder_id":"x"}' WHERE organization_id=$1`, "account_changed"},
	} {
		t.Run(name, func(t *testing.T) {
			f := setupTransfer(t)
			id := f.m.add(f.src, "", "a.txt", "aa", false)
			f.m.before = func(op, _ string, _ *transferFile) error {
				if op == "trash" { // access ends between the copy and the trash
					t.Error("trashed after access ended")
				}
				if op == "copied" {
					f.exec(c.sql, f.org)
				}
				return nil
			}
			f.worker()
			j := f.create(f.body("move", id))
			f.approve(j.ID)
			var status, reason string
			for end := time.Now().Add(10 * time.Second); status != "failed" && time.Now().Before(end); time.Sleep(20 * time.Millisecond) {
				if err := f.db.QueryRow("SELECT status,reason FROM storage_transfer_jobs WHERE id=$1", j.ID).Scan(&status, &reason); err != nil {
					t.Fatal(err)
				}
			}
			eq(t, "job", status+" "+reason, "failed "+c.reason)
			eq(t, "source", f.live(f.src), "a.txt=aa")
		})
	}
}

// A worker that lost its lease can neither record nor authorize anything.
func TestTransferTakeover(t *testing.T) {
	f := setupTransfer(t)
	id := f.m.add(f.src, "", "a.txt", "aa", false)
	stop := f.worker()
	j := f.create(f.body("copy", id))
	f.approve(j.ID)
	f.wait(j.ID, "completed")
	stop()
	f.exec("UPDATE storage_transfer_jobs SET status='queued',finished_at=NULL WHERE id=$1", j.ID)
	center, _ := newTransferCenter(f.app)
	old, err := center.claim(t.Context())
	if err != nil || old == nil {
		t.Fatal(old, err)
	}
	if again, err := center.claim(t.Context()); again != nil || err != nil {
		t.Fatal("claimed twice", err)
	}
	f.exec("UPDATE storage_transfer_jobs SET lease_until=now() WHERE id=$1", j.ID)
	now, err := center.claim(t.Context())
	if err != nil || now == nil {
		t.Fatal(now, err)
	}
	item := f.items(j.ID, "all")[0].ID
	if err := center.update(t.Context(), old, item, "reason='x'"); !errors.Is(err, errTransferStopped) {
		t.Fatal("old worker wrote", err)
	}
	if err := center.authorize(t.Context(), old); !errors.Is(err, errTransferStopped) {
		t.Fatal("old worker is authorized", err)
	}
	if err := center.authorize(t.Context(), now); err != nil {
		t.Fatal(err)
	}
	if err := center.settle(old, nil); err != nil {
		t.Fatal(err)
	}
	eq(t, "status", f.wait(j.ID, "running").Status, "running")
}

func TestTransferSubmission(t *testing.T) {
	f := setupTransfer(t)
	h := &s3GatewayHandler{app: f.app}
	size := int64(2)
	submit := func(name, sum string) TransferJob {
		t.Helper()
		id := f.m.add(f.src, "", name, "aa", false)
		s := TransferSubmission{Workspace: f.ws, User: f.uid, Key: uuid.New(), Origin: "balance", Operation: "move", Source: f.src, Destination: f.dst,
			Items: []TransferItem{{ID: id, Size: &size, Checksum: sum}}, FileConflict: "rename", FolderConflict: "ask", Approved: true, MaxBytes: 2}
		job, err := h.SubmitTransfer(t.Context(), s)
		if err != nil {
			t.Fatal(err)
		}
		if again, err := h.SubmitTransfer(t.Context(), s); err != nil || again != job {
			t.Fatal("not idempotent", err)
		}
		j, err := h.TransferStatus(t.Context(), f.ws, job)
		if err != nil {
			t.Fatal(err)
		}
		return j
	}
	f.worker()
	f.wait(submit("same.txt", "md5:aa").ID, "completed")
	eq(t, "changed file waits", f.wait(submit("changed.txt", "md5:other").ID, "review").Reason, "check_plan")
	eq(t, "conflict waits", f.wait(submit("same.txt", "md5:aa").ID, "review").Reason, "check_plan")
	eq(t, "source", f.live(f.src), "changed.txt=aa same.txt=aa")
}

func TestTransferLimitsAndBlocked(t *testing.T) {
	f := setupTransfer(t)
	big := f.m.add(f.src, "", "big", "123456", false)
	shared := f.m.add(f.src, "", "shared", "s", false)
	f.m.files[shared].blocked = "shared"
	f.holds.free = 5
	var quota atomic.Int32
	f.m.before = func(op, name string, _ *transferFile) error {
		if op == "copy" && quota.Add(1) <= 9 { // more than an item may fail
			return connectors.ErrGoogleQuota
		}
		return nil
	}
	f.worker()
	small := f.m.add(f.src, "", "small", "1", false)
	j := f.create(f.body("move", big, shared, small))
	j = f.wait(j.ID, "review")
	eq(t, "blocked", j.Unsupported, int64(1))
	f.approve(j.ID)
	f.wait(j.ID, "completed_with_errors")
	eq(t, "full", f.items(j.ID, "failed")[0].Reason, "storage_full")
	eq(t, "source", f.live(f.src), "big=123456 shared=s")
	eq(t, "destination", f.live(f.dst), "small=1")

	for name, change := range map[string]func(fiber.Map){
		"same account": func(b fiber.Map) { b["destination"] = fiber.Map{"account_id": f.src} },
		"overwrite":    func(b fiber.Map) { b["file_conflict"] = "overwrite" },
		"nested": func(b fiber.Map) {
			b["items"] = []fiber.Map{{"id": "x", "key": "a", "folder": true}, {"id": "y", "key": "a/b"}}
		},
		"nothing": func(b fiber.Map) { b["items"] = []fiber.Map{} },
	} {
		b := f.body("copy", small)
		change(b)
		if msg := f.http("POST", "", b, 400, nil); msg == "" {
			t.Error(name)
		}
	}
	b := f.body("copy", small)
	b["destination"] = fiber.Map{"account_id": uuid.New()}
	f.http("POST", "", b, 404, nil)
}
