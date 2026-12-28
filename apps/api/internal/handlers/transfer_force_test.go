package handlers

import (
	"context"
	"sync/atomic"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func (f *transferFixture) shared(parent, name, data string) string {
	id := f.m.add(f.src, parent, name, data, false)
	f.m.files[id].blocked, f.m.files[id].audience = "shared", "bob"
	return id
}

func (f *transferFixture) force(j TransferJob, on bool) TransferJob {
	f.t.Helper()
	var out TransferJob
	f.http("POST", "/"+j.ID.String()+"/force-move", fiber.Map{"plan": j.Plan, "force_move": on}, 200, &out)
	eq(f.t, "rescans without a plan", out.Status+out.Plan, "scanning")
	eq(f.t, "force", out.ForceMove, on)
	return f.wait(j.ID, "review")
}

func (f *transferFixture) approveForce(j TransferJob) {
	f.t.Helper()
	f.http("POST", "/"+j.ID.String()+"/approve", fiber.Map{"plan": j.Plan, "confirm_move": true, "confirm_force_move": true}, 200, nil)
}

func TestTransferForceMove(t *testing.T) {
	f := setupTransfer(t)
	mine := f.shared("", "mine", "1")
	linked := f.m.add(f.src, "", "linked", "2", false)
	f.m.files[linked].blocked, f.m.files[linked].audience = "linked", "bob"
	foreign := f.m.add(f.src, "", "foreign", "3", false)
	f.m.files[foreign].blocked, f.m.files[foreign].audience = "not_owned", "bob"
	folder := f.m.add(f.src, "", "Folder", "", true)
	f.m.files[folder].blocked, f.m.files[folder].audience = "shared", "bob"
	f.shared(folder, "inside", "4")
	f.worker()
	j := f.create(f.body("move", mine, linked, foreign, folder))
	path := "/" + j.ID.String()
	j = f.wait(j.ID, "review")
	eq(t, "eligible", j.ForceEligible, int64(1))
	eq(t, "nothing to move", j.FilesTotal+j.FoldersTotal, int64(0))
	eq(t, "off", j.ForceMove || can(j, "approve"), false)

	first := j.Plan
	on := fiber.Map{"plan": first, "force_move": true}
	f.http("POST", path+"/force-move?outsider=1", on, 403, nil)
	f.httpIn(f.other, "POST", path+"/force-move", on, 404, nil)
	f.http("POST", path+"/force-move", fiber.Map{"plan": first}, 400, nil)
	f.http("POST", path+"/force-move", fiber.Map{"plan": "x", "force_move": true}, 409, nil)

	seen := map[string]bool{first: true}
	for _, want := range []bool{true, false, true} {
		j = f.force(j, want)
		if seen[j.Plan] {
			t.Fatal("an old plan name came back", j.Plan)
		}
		seen[j.Plan] = true
		eq(t, "eligible", j.ForceEligible, int64(1))
		eq(t, "blocked", j.Unsupported, map[bool]int64{true: 3, false: 4}[want])
		eq(t, "files", j.FilesTotal, map[bool]int64{true: 1, false: 0}[want])
	}
	var same TransferJob
	f.http("POST", path+"/force-move", fiber.Map{"plan": j.Plan, "force_move": true}, 200, &same)
	eq(t, "no needless rescan", same.Status+same.Plan, "review"+j.Plan)

	f.http("POST", path+"/approve", fiber.Map{"plan": j.Plan, "confirm_move": true}, 400, nil)
	f.http("POST", path+"/approve", fiber.Map{"plan": j.Plan, "confirm_force_move": true}, 400, nil)
	f.http("POST", path+"/approve", fiber.Map{"plan": first, "confirm_move": true, "confirm_force_move": true}, 409, nil)
	eq(t, "no write before approval", f.m.writes, 0)
	if _, err := f.db.Exec("UPDATE storage_transfer_jobs SET status='queued',approved_by=user_id WHERE id=$1", j.ID); err == nil {
		t.Fatal("the database ran a forced move without a consent")
	}
	f.approveForce(j)
	j = f.wait(j.ID, "completed")
	eq(t, "source", f.live(f.src), "Folder/ Folder/inside=4 foreign=3 linked=2")
	eq(t, "destination", f.live(f.dst), "mine=1")
	var by uuid.UUID
	var bound bool
	if err := f.db.QueryRow("SELECT force_confirmed_by,force_confirmed_plan=plan AND force_confirmed_at IS NOT NULL FROM storage_transfer_jobs WHERE id=$1", j.ID).Scan(&by, &bound); err != nil || by != f.uid || !bound {
		t.Fatal("consent is not on record", by, bound, err)
	}
	f.http("POST", path+"/force-move", fiber.Map{"plan": j.Plan, "force_move": false}, 409, nil)
	f.undo(j.ID, undoBody(), 200)
	f.undone(j.ID, "completed")
	eq(t, "undone", f.live(f.src), "Folder/ Folder/inside=4 foreign=3 linked=2 mine=1")
}

func TestTransferForceRefused(t *testing.T) {
	f := setupTransfer(t)
	f.worker()
	plain, id := f.m.add(f.src, "", "plain", "1", false), f.shared("", "mine", "2")
	for op, item := range map[string]string{"move": plain, "copy": id} {
		j := f.create(f.body(op, item))
		j = f.wait(j.ID, "review")
		eq(t, op, j.ForceEligible, int64(0))
		f.http("POST", "/"+j.ID.String()+"/force-move", fiber.Map{"plan": j.Plan, "force_move": true}, 409, nil)
	}
	s := TransferSubmission{Workspace: f.ws, User: f.uid, Key: uuid.New(), Origin: "balance", Operation: "move", Source: f.src, Destination: f.dst,
		Items: []TransferItem{{ID: id}}, FileConflict: "rename", FolderConflict: "ask", Approved: true, MaxBytes: 9}
	job, err := (&s3GatewayHandler{app: f.app}).SubmitTransfer(t.Context(), s)
	if err != nil {
		t.Fatal(err)
	}
	j := f.wait(job, "review")
	eq(t, "balance", j.ForceEligible, int64(0))
	f.http("POST", "/"+job.String()+"/force-move", fiber.Map{"plan": j.Plan, "force_move": true}, 409, nil)
}

// Later changes are not covered by the consent, also not through a retry.
func TestTransferForceChanged(t *testing.T) {
	for name, c := range map[string]struct {
		op, reason string
		change     func(o *fakeObject)
	}{
		"audience before copy":  {"copy", "sharing_changed", func(o *fakeObject) { o.audience = "bob eve" }},
		"audience before trash": {"trash", "sharing_changed", func(o *fakeObject) { o.audience = "bob eve" }},
		"content before copy":   {"copy", "changed", func(o *fakeObject) { o.data = "new" }},
		"newly shared file":     {"copy", "denied", func(o *fakeObject) { o.blocked, o.audience = "shared", "bob" }},
	} {
		t.Run(name, func(t *testing.T) {
			f := setupTransfer(t)
			target := f.shared("", "mine", "1")
			ids := []string{target}
			if name == "newly shared file" { // it was private when the plan was reviewed
				target = f.m.add(f.src, "", "private", "2", false)
				ids = append(ids, target)
			}
			var once atomic.Bool
			f.m.before = func(op, n string, _ *transferFile) error {
				f.m.mu.Lock()
				defer f.m.mu.Unlock()
				if o := f.m.files[target]; op == c.op && n == o.name && once.CompareAndSwap(false, true) {
					c.change(o)
				}
				return nil
			}
			f.worker()
			j := f.create(f.body("move", ids...))
			j = f.force(f.wait(j.ID, "review"), true)
			f.approveForce(j)
			for range 2 {
				j = f.wait(j.ID, "completed_with_errors")
				eq(t, "reason", f.items(j.ID, "failed")[0].Reason, c.reason)
				eq(t, "source kept", f.m.trashed(transferRef{ID: target}), false)
				f.http("POST", "/"+j.ID.String()+"/retry", nil, 200, nil)
			}
		})
	}
}

// The consent is on record, so a restart neither asks again nor loses it.
func TestTransferForceRestart(t *testing.T) {
	f := setupTransfer(t)
	id := f.shared("", "mine", "1")
	hit := make(chan struct{})
	var once atomic.Bool
	f.m.before = func(op, _ string, file *transferFile) error {
		if op == "trash" {
			eq(t, "consent", file.Force, "bob")
			if once.CompareAndSwap(false, true) {
				close(hit)
				return context.Canceled
			}
		}
		return nil
	}
	stop := f.worker()
	j := f.create(f.body("move", id))
	f.approveForce(f.force(f.wait(j.ID, "review"), true))
	<-hit
	stop()
	eq(t, "source kept", f.live(f.src), "mine=1")
	f.worker()
	f.wait(j.ID, "completed")
	eq(t, "source", f.live(f.src), "")
	eq(t, "destination", f.live(f.dst), "mine=1")
	eq(t, "writes", f.m.writes, 1)
}

// The worker that finished the first scan may settle only after the switch.
func TestTransferForceOutrunsSettle(t *testing.T) {
	f := setupTransfer(t)
	j := f.create(f.body("move", f.shared("", "mine", "1")))
	center, err := newTransferCenter(f.app)
	if err != nil {
		t.Fatal(err)
	}
	scan := func() *TransferJob {
		t.Helper()
		old, err := center.claim(t.Context())
		if err != nil || old == nil {
			t.Fatal(old, err)
		}
		src, _ := center.endpoint(t.Context(), f.ws, &f.src, uuid.Nil)
		dst, _ := center.endpoint(t.Context(), f.ws, &f.dst, uuid.Nil)
		if err = center.scan(t.Context(), old, src, dst); err != nil {
			t.Fatal(err)
		}
		return old
	}
	old := scan()
	j = f.wait(j.ID, "review")
	f.http("POST", "/"+j.ID.String()+"/force-move", fiber.Map{"plan": j.Plan, "force_move": true}, 200, nil)
	if err = center.settle(old, nil); err != nil {
		t.Fatal(err)
	}
	eq(t, "still scanning", f.wait(j.ID, "scanning").FinishedAt == nil, true)

	// A rescan that is paused continues as a rescan, not as an approved run.
	f.http("POST", "/"+j.ID.String()+"/pause", nil, 200, nil)
	f.http("POST", "/"+j.ID.String()+"/resume", nil, 200, nil)
	f.wait(j.ID, "scanning")
	_ = center.settle(scan(), nil)
	eq(t, "files", f.wait(j.ID, "review").FilesTotal, int64(1))
}
