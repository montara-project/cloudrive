package handlers

import (
	"context"
	"strings"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func (p balanceProposal) item(t *testing.T, file string) balanceItem {
	t.Helper()
	for _, i := range p.Items {
		if i.FileID == file {
			return i
		}
	}
	t.Fatalf("%s is not in the proposal: %+v", file, p.Items)
	return balanceItem{}
}

func TestBalanceProposePostgres(t *testing.T) {
	w := setupBalance(t)
	full := w.account("full", 9500, 10000)
	alias := w.account("full", 9500, 10000) // the same Google user again
	small := w.account("small", 100, 1000)
	roomy := w.account("roomy", 1000, 10000)
	w.account("tight", 6950, 10000) // free space, but near its own target
	w.file(full, "big", 1500)
	w.file(full, "shared", 900).Shared = true
	w.file(full, "young", 1200).ModifiedAt = time.Now() // changed since it was indexed
	w.file(full, "foreign", 1200).Owner = "roomy"
	w.file(full, "native", 1200).MimeType = "application/vnd.google-apps.document"
	w.file(full, "free", 1200).Quota = 0
	w.file(full, "tiny", 20)
	w.file(full, "more", 800)

	p := w.proposal(full)
	if p.State != "open" || p.Origin != "manual" || p.Estimated != 3200*balanceMiB || len(p.Items) != 3 {
		t.Fatalf("%+v", p)
	}
	for file, method := range map[string]string{"big": "transfer", "shared": "ownership", "more": "transfer"} {
		if i := p.item(t, file); i.Method != method || i.State != "proposed" || *i.Destination != roomy {
			t.Errorf("%s: %+v", file, i)
		}
	}
	if len(w.jobs)+len(w.writes) != 0 {
		t.Fatal("a proposal must not change anything", w.jobs, w.writes)
	}
	w.call("POST", "/proposals", fiber.Map{"source_account_id": full}, 409, nil)
	w.call("POST", "/proposals/"+p.ID.String()+"/dismiss", nil, 200, &p)
	if p.State != "dismissed" {
		t.Fatal(p.State)
	}
	// Allowed destinations: the alias shares the quota and small is too small.
	policy := fiber.Map{"enabled": true, "interval_hours": 24, "trigger_percent": 90, "target_percent": 70, "min_size_bytes": 1 << 20, "min_age_days": 30,
		"max_items": 10, "destination_account_ids": []uuid.UUID{alias}, "shared_files": "skip"}
	w.call("PUT", "/policies/"+full.String(), policy, 200, nil)
	w.call("POST", "/proposals", fiber.Map{"source_account_id": full}, 409, nil)
	policy["destination_account_ids"] = []uuid.UUID{small}
	w.call("PUT", "/policies/"+full.String(), policy, 200, nil)
	if p = w.proposal(full); len(p.Items) != 1 || p.Items[0].FileID != "tiny" {
		t.Fatalf("small has 600 MiB below its target, so only tiny fits: %+v", p.Items)
	}
	policy["target_percent"] = 95
	w.call("PUT", "/policies/"+full.String(), policy, 400, nil)
	policy["target_percent"], policy["destination_account_ids"] = 70, []uuid.UUID{uuid.New()}
	w.call("PUT", "/policies/"+full.String(), policy, 404, nil)

	w.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", w.org)
	w.call("GET", "/policies", nil, 403, nil)
	w.call("POST", "/proposals", fiber.Map{"source_account_id": full}, 403, nil)
	w.call("POST", "/proposals/"+p.ID.String()+"/approve", fiber.Map{"item_ids": []uuid.UUID{p.Items[0].ID}, "confirm": true}, 403, nil)
}

func TestBalanceApprovePostgres(t *testing.T) {
	w := setupBalance(t)
	full := w.account("full", 9900, 10000)
	w.account("roomy", 1000, 10000)
	for _, id := range []string{"a", "b", "changed", "sharedlater", "left"} {
		w.file(full, id, 500)
	}
	w.file(full, "own", 400).Shared = true
	p := w.proposal(full)
	path := "/proposals/" + p.ID.String()
	ids := func(files ...string) (out []uuid.UUID) {
		for _, f := range files {
			out = append(out, p.item(t, f).ID)
		}
		return
	}
	w.call("POST", path+"/approve", fiber.Map{"item_ids": ids("a")}, 400, nil)
	w.call("POST", path+"/approve", fiber.Map{"item_ids": ids("own"), "confirm": true}, 400, nil)
	w.call("POST", path+"/approve", fiber.Map{"item_ids": []uuid.UUID{uuid.New()}, "confirm": true}, 400, nil)
	if len(w.jobs) != 0 {
		t.Fatal(w.jobs)
	}
	w.files["changed"].MD5 = "other"
	w.files["sharedlater"].Shared = true
	w.busy = errBalanceLost // stored, but the answer is lost
	body := fiber.Map{"item_ids": ids("a", "b", "changed", "sharedlater"), "confirm": true}
	w.call("POST", path+"/approve", body, 200, &p)
	want := map[string][2]string{"a": {"submitting", "retry"}, "b": {"submitting", "retry"}, "changed": {"skipped", "changed"},
		"sharedlater": {"skipped", "changed"}, "left": {"skipped", "not_selected"}, "own": {"proposed", ""}}
	check := func() {
		t.Helper()
		for f, s := range want {
			if i := p.item(t, f); i.State != s[0] || i.Reason != s[1] {
				t.Errorf("%s: %+v", f, i)
			}
		}
	}
	check()
	// Another admin retries. The job keeps its key, files and first approver.
	w.busy = nil
	w.call("POST", path+"/approve", body, 200, &p)
	want["a"], want["b"] = [2]string{"submitted", ""}, [2]string{"submitted", ""}
	check()
	if len(w.jobs) != 1 {
		t.Fatalf("%+v", w.jobs)
	}
	for key, j := range w.jobs {
		if len(j.Items) != 2 || j.Bytes != 1000*balanceMiB || j.User != w.uid || j.Source != full || j.Items[0] != (balanceBatchItem{"a", "md5-a", 500 * balanceMiB}) || *p.item(t, "a").Job != key {
			t.Errorf("%+v", j)
		}
	}
	w.call("POST", path+"/approve", body, 409, nil)
	w.call("POST", path+"/dismiss", nil, 409, nil)

	// No space left, then an expired proposal.
	w.exec("DELETE FROM balance_proposals WHERE workspace_id=$1", w.ws)
	p = w.proposal(full)
	path = "/proposals/" + p.ID.String()
	w.quota["roomy"] = known(10000*balanceMiB, 550*balanceMiB)
	w.call("POST", path+"/approve", fiber.Map{"item_ids": ids("a", "b"), "confirm": true}, 200, &p)
	want = map[string][2]string{"a": {"skipped", "no_space"}, "b": {"skipped", "no_space"}}
	check()
	w.quota["roomy"] = known(10000*balanceMiB, 9000*balanceMiB)
	p = w.proposal(full)
	w.exec("UPDATE balance_proposals SET expires_at=now() WHERE id=$1", p.ID)
	w.call("POST", "/proposals/"+p.ID.String()+"/approve", fiber.Map{"item_ids": ids("a"), "confirm": true}, 409, nil)
	if len(w.jobs) != 1 {
		t.Fatal("no new job expected", w.jobs)
	}
}

func TestBalanceSharedFolderPostgres(t *testing.T) {
	w := setupBalance(t)
	full := w.account("full", 9000, 10000)
	w.account("roomy", 0, 10000)
	member := w.account("member", 1000, 10000)
	w.file(full, "doc", 500).Shared = true
	w.folders["folder/member"] = true
	w.call("PUT", "/policies/"+full.String(), fiber.Map{"enabled": false, "interval_hours": 24, "trigger_percent": 80, "target_percent": 70, "min_size_bytes": 1 << 20,
		"min_age_days": 0, "max_items": 10, "destination_account_ids": []uuid.UUID{}, "shared_files": "copy"}, 200, nil)
	p := w.proposal(full)
	i := p.item(t, "doc")
	if !i.SameFolder || *i.Destination != member || i.Method != "transfer" {
		t.Fatalf("%+v", i)
	}
	w.folders["folder/member"] = false
	w.call("POST", "/proposals/"+p.ID.String()+"/approve", fiber.Map{"item_ids": []uuid.UUID{i.ID}, "confirm": true}, 200, &p)
	if i = p.item(t, "doc"); i.State != "skipped" || i.Reason != "denied" || len(w.jobs) != 0 {
		t.Fatalf("%+v", i)
	}
}

func TestBalanceSchedulePostgres(t *testing.T) {
	w := setupBalance(t)
	full := w.account("full", 8500, 10000)
	w.account("roomy", 1000, 10000)
	w.file(full, "a", 1500)
	policy := fiber.Map{"enabled": true, "interval_hours": 6, "trigger_percent": 90, "target_percent": 70, "min_size_bytes": 1 << 20, "min_age_days": 30,
		"max_items": 10, "destination_account_ids": []uuid.UUID{}, "shared_files": "skip"}
	run := func(want string) balancePolicy {
		t.Helper()
		w.exec("UPDATE balance_policies SET next_at=now() WHERE account_id=$1", full)
		if ran, err := w.b.runDue(context.Background()); !ran || err != nil {
			t.Fatal(ran, err)
		}
		if ran, err := w.b.runDue(context.Background()); ran || err != nil {
			t.Fatal("a policy must run once per interval", ran, err)
		}
		list, err := loadPolicies(context.Background(), w.db, w.ws)
		if err != nil {
			t.Fatal(err)
		}
		for _, p := range list {
			if p.Account == full {
				if p.LastResult != want {
					t.Fatalf("got %q want %q", p.LastResult, want)
				}
				return p
			}
		}
		t.Fatal("policy missing")
		return balancePolicy{}
	}
	w.call("PUT", "/policies/"+full.String(), policy, 200, nil)
	run("below_trigger")
	policy["trigger_percent"] = 80
	w.call("PUT", "/policies/"+full.String(), policy, 200, nil)
	run("created")
	run("open_proposal")
	var list []balanceProposal
	w.call("GET", "/proposals", nil, 200, &list)
	if len(list) != 1 || list[0].Origin != "schedule" || list[0].State != "open" || len(w.jobs)+len(w.writes) != 0 {
		t.Fatalf("%+v", list)
	}
	w.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", w.org)
	if p := run("not_authorized"); p.Enabled {
		t.Fatal("a policy without an authorized person must stop")
	}
}

func TestBalanceWithoutLinkFailsClosed(t *testing.T) {
	w := setupBalance(t)
	full := w.account("full", 9000, 10000)
	w.file(full, "a", 500)
	w.b.link = balanceUnlinked{}
	if raw := w.call("POST", "/proposals", fiber.Map{"source_account_id": full}, 502, nil); !strings.Contains(raw, "not available") {
		t.Fatal(raw)
	}
}

func TestBalanceOwnershipPostgres(t *testing.T) {
	w := setupBalance(t)
	from := w.account("from", 9000, 10000)
	to := w.account("to", 1000, 2000)
	w.file(from, "doc", 600).Shared = true
	w.file(from, "second", 600)
	w.file(from, "dir", 1).Folder = true
	w.grants["doc/to"] = connectors.BalanceAccess{Role: "reader"}
	body := fiber.Map{"source_account_id": from, "destination_account_id": to, "file_ids": []string{"doc", "second", "dir"}}
	var checks []ownershipCheck
	w.call("POST", "/ownership/preview", body, 200, &checks)
	got := map[string]string{}
	for _, c := range checks {
		got[c.FileID] = c.Reason
		if c.Allowed != (c.Reason == "") || c.Mode != "offer" {
			t.Errorf("%+v", c)
		}
	}
	// 1000 free, 100 reserved: only one of the two files fits.
	if got["doc"] != "" || got["second"] != "no_space" || got["dir"] != "folder" {
		t.Fatal(got)
	}
	w.call("POST", "/ownership", body, 400, nil)
	body["confirm"] = "TRANSFER OWNERSHIP"
	w.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1", w.org)
	w.call("POST", "/ownership", body, 403, nil)
	w.exec("UPDATE organization_members SET role='owner' WHERE organization_id=$1", w.org)
	if len(w.writes) != 0 {
		t.Fatal(w.writes)
	}
	offer := func() balanceOwnership {
		t.Helper()
		var res []ownershipResult
		w.call("POST", "/ownership", body, 200, &res)
		for _, r := range res {
			if r.FileID == "doc" && r.Ownership != nil {
				return *r.Ownership
			}
		}
		t.Fatalf("%+v", res)
		return balanceOwnership{}
	}
	o := offer()
	if o.State != "pending" || w.files["doc"].Owner != "from" {
		t.Fatalf("an offer must wait for the recipient: %+v", o)
	}
	path := func(o balanceOwnership, action string) string { return "/ownership/" + o.ID.String() + action }
	// Cancel restores the reader role.
	w.call("POST", path(o, "/cancel"), nil, 200, &o)
	if o.State != "canceled" || w.grants["doc/to"] != (connectors.BalanceAccess{Role: "reader"}) {
		t.Fatalf("%+v %+v", o, w.grants)
	}
	w.call("POST", path(o, "/accept"), fiber.Map{"confirm": "ACCEPT OWNERSHIP"}, 409, nil)

	o = offer()
	w.call("POST", path(o, "/accept"), fiber.Map{"confirm": "yes"}, 400, nil)
	w.quota["to"] = known(2000*balanceMiB, 300*balanceMiB)
	w.call("POST", path(o, "/accept"), fiber.Map{"confirm": "ACCEPT OWNERSHIP"}, 409, nil)
	w.quota["to"] = known(2000*balanceMiB, 1000*balanceMiB)
	w.refuse = connectors.ErrDenied
	w.call("POST", path(o, "/accept"), fiber.Map{"confirm": "ACCEPT OWNERSHIP"}, 200, &o)
	if o.State != "pending" || o.Reason != "refused" || len(w.holds) != 0 {
		t.Fatalf("%+v %v", o, w.holds)
	}
	// The change is applied but its answer is lost: live state decides.
	w.refuse, w.lose = nil, errBalanceLost
	w.call("POST", path(o, "/accept"), fiber.Map{"confirm": "ACCEPT OWNERSHIP"}, 200, &o)
	if o.State != "completed" || w.files["doc"].Owner != "to" || len(w.holds) != 0 {
		t.Fatalf("%+v %v", o, w.holds)
	}
}

func TestBalanceOwnershipUnclearPostgres(t *testing.T) {
	w := setupBalance(t)
	from, to := w.account("from", 9000, 10000), w.account("to", 1000, 5000)
	w.file(from, "doc", 100)
	body := fiber.Map{"source_account_id": from, "destination_account_id": to, "file_ids": []string{"doc"}, "confirm": "TRANSFER OWNERSHIP"}
	w.refuse = errBalanceLost // no answer and nothing visible yet
	var res []ownershipResult
	w.call("POST", "/ownership", body, 200, &res)
	o := res[0].Ownership
	if res[0].OK || o == nil || o.State != "requesting" || o.Reason != "unclear" {
		t.Fatalf("%+v %+v", res, o)
	}
	path := "/ownership/" + o.ID.String()
	w.call("POST", path+"/check", nil, 409, nil)
	w.call("POST", "/ownership", body, 200, &res)
	if res[0].Reason != "already_offered" || len(w.writes) != 1 {
		t.Fatalf("a second offer must wait: %+v %v", res, w.writes)
	}
	w.exec("UPDATE balance_ownerships SET updated_at=now()-interval '3 minutes' WHERE id=$1", o.ID)
	w.call("POST", path+"/check", nil, 200, o)
	if o.State != "failed" {
		t.Fatalf("%+v", o)
	}
	// Same Workspace domain: one direct step. Other combinations are refused.
	w.refuse = nil
	org := connectors.PoolQuota{Organization: true}
	w.quota["from"], w.quota["to"] = org, org
	w.email["from"], w.email["to"] = "a@one.test", "b@two.test"
	w.call("POST", "/ownership", body, 200, &res)
	if res[0].Reason != "different_organization" {
		t.Fatalf("%+v", res)
	}
	w.email["to"] = "b@ONE.test"
	w.call("POST", "/ownership", body, 200, &res)
	if !res[0].OK || res[0].Ownership.State != "completed" || w.files["doc"].Owner != "to" {
		t.Fatalf("%+v", res)
	}
}
