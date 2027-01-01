package handlers

import (
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestQuotaAlerts(t *testing.T) {
	now := time.Now()
	view := func(used, reserve int64, warning, critical int) capacityView {
		total := int64(1000)
		v := capacityView{AccountID: uuid.New(), usable: true, MeasuredAt: &now, Total: &total, Used: &used, Reserve: reserve, Warning: warning, Critical: critical, Target: 1}
		v.QuotaGroup = v.AccountID
		v.derive()
		return v
	}
	soon, later := now.Add(48*time.Hour), now.Add(30*24*time.Hour)
	for want, v := range map[string]capacityView{
		"full": view(1000, 0, 80, 90), "reserve": view(800, 200, 80, 90), "critical": view(700, 0, 50, 60), "warning": view(850, 0, 95, 99), "": view(849, 0, 80, 90),
	} {
		if got := v.alertState(now); got != want {
			t.Errorf("got %q want %q", got, want)
		}
	}
	v := view(100, 200, 80, 90)
	if v.Forecast.ReserveAt = &later; v.alertState(now) != "" {
		t.Error("a distant reserve is not urgent")
	}
	if v.Forecast.ReserveAt = &soon; v.alertState(now) != "reserve_soon" {
		t.Error("missed a reserve that is reached in two days")
	}
	if v = view(1000, 0, 80, 90); true {
		v.usable = false
		if v.alertState(now) != "" {
			t.Error("a disconnected account needs sign-in first")
		}
	}

	// Two connections of one Google user: only the newest reading counts.
	old, fresh := view(1000, 0, 80, 90), view(100, 0, 80, 90)
	before := now.Add(-time.Hour)
	old.MeasuredAt, fresh.QuotaGroup = &before, old.QuotaGroup
	if got := quotaAlerts([]capacityView{old, fresh}, now); len(got) != 0 {
		t.Errorf("%+v", got)
	}
	old.MeasuredAt, fresh.MeasuredAt = &now, &before
	if got := quotaAlerts([]capacityView{old, fresh}, now); len(got) != 1 || *got[0].AccountID != old.AccountID {
		t.Errorf("%+v", got)
	}
}

func TestCapacityAlertsPostgres(t *testing.T) {
	f := setupCapacity(t)
	list := func(ws uuid.UUID) map[string]capacityAlert {
		t.Helper()
		var alerts []capacityAlert
		f.http(ws, "GET", "/alerts", "", 200, &alerts)
		out := map[string]capacityAlert{}
		for _, a := range alerts {
			id := "none"
			if a.AccountID != nil {
				id = a.AccountID.String()
			}
			key := a.Kind + ":" + id
			if _, double := out[key]; double || !strings.HasPrefix(a.ID, "alert:"+a.Kind+":") {
				t.Fatalf("%s: %+v", key, alerts)
			}
			out[key] = a
		}
		return out
	}
	if got := list(f.ws); len(got) != 0 {
		t.Fatalf("%+v", got)
	}
	f.http(f.ws, "POST", "/refresh", "", 200, nil)
	// The editor is connected twice, with 13 of 15 GB used and a 3 GB reserve.
	got := list(f.ws)
	if len(got) != 1 {
		t.Fatalf("%+v", got)
	}
	for _, a := range got {
		if a.Kind != "capacity" || a.State != "reserve" || *a.AccountID != f.editor && *a.AccountID != f.alias {
			t.Fatalf("%+v", a)
		}
	}

	f.exec("UPDATE storage_accounts SET status='expired' WHERE id=$1", f.solo)
	pool := uuid.New()
	f.exec("INSERT INTO storage_pools(id,workspace_id,name,folder_id,folder_name) VALUES($1,$2,'p','root1','p')", pool, f.ws)
	upload := func(account *uuid.UUID, state, reason, ago string) {
		f.exec(`INSERT INTO storage_pool_uploads(pool_id,user_id,idempotency_key,request_hash,folder_id,name,size,mime_type,state,reason,account_id,finished_at)
 VALUES($1,$2,gen_random_uuid(),'x','root1','f',1,'text/plain',$3,$4,$5,now()-$6::interval)`, pool, f.uid, state, reason, account, ago)
	}
	upload(&f.owner, "failed", "provider_error", "9 days") // too old
	upload(&f.owner, "failed", "provider_error", "3 hours")
	f.exec("INSERT INTO category_scans(account_id,revision,generation,indexed,failure,partial) VALUES($1,1,gen_random_uuid(),false,'quota',false)", f.owner)
	// Failures before the last complete scan are solved.
	f.exec("INSERT INTO category_history(account_id,workspace_id,action,reason) VALUES($1,$2,'failed','quota'),($1,$2,'warning','quota'),($1,$2,'indexed',''),($1,$2,'failed','quota')", f.owner, f.ws)
	got = list(f.ws)
	if len(got) != 2 || got["account:"+f.solo.String()].State != "expired" {
		t.Fatalf("a single failure is not repeated: %+v", got)
	}
	upload(&f.owner, "failed", "provider_error", "2 hours")
	upload(nil, "failed", "no_capacity", "2 hours")
	upload(nil, "failed", "no_capacity", "1 hour")
	f.exec("INSERT INTO category_history(account_id,workspace_id,action,reason) VALUES($1,$2,'failed','timeout')", f.owner, f.ws)
	got = list(f.ws)
	up, none, scan := got["upload:"+f.owner.String()], got["upload:none"], got["sync:"+f.owner.String()]
	if len(got) != 5 || up.Count != 2 || up.Reason != "provider_error" || none.Count != 2 || none.Reason != "no_capacity" || scan.Count != 2 || scan.Reason != "quota" {
		t.Fatalf("%+v", got)
	}
	if other := list(f.other); len(other) != 0 {
		t.Fatalf("another workspace sees %+v", other)
	}
	// A later success or a pause ends the problem.
	upload(&f.owner, "completed", "", "1 minute")
	f.exec("UPDATE storage_accounts SET category_paused=true WHERE id=$1", f.owner)
	if got = list(f.ws); len(got) != 2 {
		t.Fatalf("%+v", got)
	}
	f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
	f.http(f.ws, "GET", "/alerts", "", 403, nil)
}
