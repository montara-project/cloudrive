package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const gib = int64(1) << 30

// aboutGoogle answers only the read of a user's storage totals.
type aboutGoogle struct {
	mu    sync.Mutex
	used  map[string]int64
	total int64
	fail  int
	calls int
}

func (g *aboutGoogle) RoundTrip(r *http.Request) (*http.Response, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	user, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if r.Method != "GET" || r.URL.Path != "/drive/v3/about" {
		return nil, errors.New("unexpected request")
	}
	g.calls++
	if g.fail != 0 {
		return watchResponse(g.fail, `{"error":{"message":"secret-body"}}`), nil
	}
	return watchResponse(200, fmt.Sprintf(`{"user":{"permissionId":"perm-%s","emailAddress":"%s@gmail.com"},"storageQuota":{"limit":"%d","usage":"%d","usageInDrive":"%d","usageInDriveTrash":"%d"}}`,
		user, user, g.total, g.used[user], g.used[user]/2, g.used[user]/4)), nil
}

func (g *aboutGoogle) set(user string, used int64) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.used[user] = used
}

type capacityFixture struct {
	*poolFixture
	google *aboutGoogle
	gate   *s3GatewayHandler
}

func setupCapacity(t *testing.T) *capacityFixture {
	f := &capacityFixture{poolFixture: setupPools(t), google: &aboutGoogle{total: 15 * gib, used: map[string]int64{"owner": 6 * gib, "editor": 13 * gib, "solo": gib}}}
	old := http.DefaultTransport
	http.DefaultTransport = f.google
	t.Cleanup(func() { http.DefaultTransport = old })
	f.app.Connectors = &connectors.Registry{GoogleClientID: "id", GoogleClientSecret: "secret", AllowPrivateEndpoints: true, Credentials: func(_ context.Context, id uuid.UUID) ([]byte, error) {
		return json.Marshal(map[string]string{"access_token": f.drive.users[id].id, "refresh_token": "r"})
	}}
	f.gate = &s3GatewayHandler{app: f.app}
	f.gate.RegisterCapacity(f.api, func(c fiber.Ctx) error { return c.Next() })
	return f
}

func (f *capacityFixture) http(ws uuid.UUID, method, path, body string, status int, out any) string {
	f.t.Helper()
	req := httptest.NewRequest(method, "/workspaces/"+ws.String()+"/manager/capacity"+path, strings.NewReader(body))
	res, err := f.api.Test(req, fiber.TestConfig{Timeout: 20 * time.Second})
	if err != nil {
		f.t.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode != status || strings.Contains(string(raw), "perm-") || strings.Contains(string(raw), "secret") {
		f.t.Fatalf("%s %s: got %d want %d: %s", method, path, res.StatusCode, status, raw)
	}
	if out != nil {
		if err := json.Unmarshal(raw, &struct{ Data any }{out}); err != nil {
			f.t.Fatal(err)
		}
	}
	return string(raw)
}

func (r capacityReport) of(id uuid.UUID) capacityView {
	for _, v := range r.Accounts {
		if v.AccountID == id {
			return v
		}
	}
	return capacityView{}
}

func TestForecastCapacity(t *testing.T) {
	start, total := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC), int64(1000)
	line := func(n int, from, step int64, total *int64) (out []capacitySample) {
		for i := range n {
			out = append(out, capacitySample{MeasuredAt: start.AddDate(0, 0, i), Total: total, Used: from + int64(i)*step})
		}
		return
	}
	for name, tc := range map[string]struct {
		samples []capacitySample
		state   string
	}{
		"none": {nil, "insufficient_data"}, "short": {line(6, 0, 10, &total), "insufficient_data"},
		"flat": {line(9, 5, 0, &total), "not_growing"}, "shrinking": {line(9, 500, -9, &total), "not_growing"},
		"no limit": {line(9, 5, 10, nil), "no_limit"}, "growing": {line(9, 0, 10, &total), "ok"},
	} {
		if got := forecastCapacity(tc.samples, 0, 80, 90); got.State != tc.state {
			t.Errorf("%s: %+v", name, got)
		}
	}
	// 100 used on day 10, growing by 10 a day.
	got := forecastCapacity(line(11, 0, 10, &total), 300, 80, 90)
	for want, at := range map[int]*time.Time{70: got.WarningAt, 80: got.CriticalAt, 60: got.ReserveAt, 90: got.FullAt} {
		if at == nil || at.Sub(start.AddDate(0, 0, 10+want)).Abs() > time.Minute {
			t.Errorf("want day %d after the last sample, got %v", want, at)
		}
	}
	if got = forecastCapacity(line(11, 800, 10, &total), 300, 80, 90); got.WarningAt != nil || got.ReserveAt != nil || got.FullAt == nil {
		t.Errorf("reached levels have no date: %+v", got)
	}
	bad := line(11, 0, 10, &total)
	bad[4].Used, bad[4].Partial = 0, true
	if got = forecastCapacity(bad, 0, 80, 90); got.Days != 10 || *got.BytesPerDay != 10 {
		t.Errorf("an incomplete scan moved the trend: %+v", got)
	}
}

func TestCapacityHTTPPostgres(t *testing.T) {
	f := setupCapacity(t)
	var r capacityReport
	f.http(f.ws, "GET", "", "", 200, &r)
	if v := r.of(f.owner); v.Used != nil || v.Available != nil || v.Level != "unknown" || v.Reserve != 3*gib || !v.ReserveIsDefault || f.google.calls != 0 {
		t.Fatalf("unmeasured %+v", v)
	}
	f.http(f.ws, "POST", "/refresh", "", 200, &r)
	if v := r.of(f.owner); *v.Used != 6*gib || *v.Drive != 3*gib || *v.Trash != 3*gib/2 || *v.Other != 3*gib || *v.Available != 6*gib || v.Level != "ok" || v.QuotaKind != "personal" {
		t.Fatalf("%+v", v)
	}
	// 13 of 15 GB used: inside the reserve, so nothing is available.
	if v := r.of(f.editor); *v.Available != 0 || *v.Free != 2*gib || v.Level != "warning" || *v.OverTarget != 13*gib-int64(10.5*float64(gib)) {
		t.Fatalf("%+v", v)
	}
	if r.of(f.editor).QuotaGroup != r.of(f.alias).QuotaGroup || r.of(f.owner).QuotaGroup != f.owner {
		t.Fatal("wrong quota groups")
	}
	if r.Totals.Accounts != 4 || r.Totals.Total != 45*gib || r.Totals.Used != 20*gib || r.Totals.Warning != 1 {
		t.Fatalf("an alias was counted twice: %+v", r.Totals)
	}
	calls := f.google.calls
	f.http(f.ws, "POST", "/refresh", "{}", 200, nil)
	if f.google.calls != calls {
		t.Fatal("measured again within a minute")
	}

	// A failure is reported and keeps the last reading.
	f.exec("UPDATE storage_capacity_accounts SET attempted_at='-infinity',measured_at=measured_at-interval '1 hour'")
	f.google.fail = 401
	f.http(f.ws, "POST", "/refresh", fmt.Sprintf(`{"account_ids":[%q]}`, f.owner), 200, &r)
	if v := r.of(f.owner); v.Failure != "denied" || *v.Used != 6*gib || r.of(f.solo).Failure != "" {
		t.Fatalf("%+v", v)
	}
	f.google.fail = 0

	var v capacityView
	put := func(id uuid.UUID, reserve string, warning, critical, target, status int) {
		t.Helper()
		var out any
		if status == 200 {
			v = capacityView{}
			out = &v
		}
		f.http(f.ws, "PUT", "/accounts/"+id.String(), fmt.Sprintf(`{"reserve_bytes":%s,"warning_percent":%d,"critical_percent":%d,"target_percent":%d}`, reserve, warning, critical, target), status, out)
	}
	if put(f.owner, "1073741824", 30, 50, 20, 200); v.Reserve != gib || v.ReserveIsDefault || *v.Available != 8*gib || v.Level != "warning" {
		t.Fatalf("%+v", v)
	}
	if put(f.owner, "null", 80, 90, 70, 200); v.Reserve != 3*gib || !v.ReserveIsDefault {
		t.Fatalf("%+v", v)
	}
	// Two accounts of one Google user share the larger reserve, and one
	// without its own value still counts with the default.
	if put(f.editor, "0", 80, 90, 70, 200); v.Reserve != 3*gib || *v.ReserveSetting != 0 {
		t.Fatalf("%+v", v)
	}
	if put(f.alias, "1073741824", 80, 90, 70, 200); *v.Available != gib {
		t.Fatalf("%+v", v)
	}
	if put(f.editor, "0", 80, 90, 70, 200); v.Reserve != gib {
		t.Fatalf("%+v", v)
	}
	put(f.owner, "-1", 80, 90, 70, 400)
	put(f.owner, "9999999999999", 80, 90, 70, 400)
	put(f.owner, "0", 80, 80, 70, 400)
	put(f.owner, "0", 80, 101, 70, 400)
	put(f.owner, "0", 80, 90, 80, 400)
	put(uuid.New(), "0", 80, 90, 70, 404)
	f.http(f.other, "PUT", "/accounts/"+f.owner.String(), `{"warning_percent":80,"critical_percent":90,"target_percent":70}`, 404, nil)
	f.http(f.ws, "POST", "/refresh", `{"account_ids":["x"]}`, 400, nil)

	f.exec(`INSERT INTO storage_capacity_samples(account_id,day,measured_at,total_bytes,used_bytes,partial)
 SELECT $1,((now() AT TIME ZONE 'UTC')::date-n),now()-n*interval '1 day',$2,$3::bigint-n*104857600,false FROM generate_series(1,20) n`, f.owner, 15*gib, 6*gib)
	var history struct {
		Samples  []capacitySample
		Forecast capacityForecast
	}
	f.http(f.ws, "GET", "/accounts/"+f.owner.String()+"/history?days=10", "", 200, &history)
	if len(history.Samples) != 10 || history.Samples[9].Used != 6*gib || history.Forecast.State != "ok" || history.Forecast.Days != 21 || history.Forecast.ReserveAt == nil {
		t.Fatalf("%+v", history)
	}
	f.http(f.ws, "GET", "/accounts/"+f.owner.String()+"/history?days=91", "", 400, nil)
	f.http(f.other, "GET", "/accounts/"+f.owner.String()+"/history", "", 404, nil)

	// Another storage behind the same account starts a new history.
	f.exec("UPDATE storage_accounts SET external_account_id=external_account_id||'x' WHERE id=$1", f.owner)
	f.http(f.ws, "GET", "", "", 200, &r)
	if v := r.of(f.owner); v.Used != nil || v.MeasuredAt != nil || v.Forecast.Days != 0 {
		t.Fatalf("%+v", v)
	}
	f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
	for _, p := range [][2]string{{"GET", ""}, {"POST", "/refresh"}, {"PUT", "/accounts/" + f.owner.String()}, {"GET", "/accounts/" + f.owner.String() + "/history"}} {
		f.http(f.ws, p[0], p[1], `{"warning_percent":80,"critical_percent":90,"target_percent":70}`, 403, nil)
	}
}

func TestCapacitySamplerPostgres(t *testing.T) {
	f := setupCapacity(t)
	f.exec("INSERT INTO storage_capacity_samples(account_id,day,measured_at,used_bytes,partial) VALUES($1,current_date-100,now(),1,false)", f.owner)
	var wg sync.WaitGroup
	for range 3 { // three servers
		wg.Go(func() { sampleCapacity(t.Context(), f.app) })
	}
	wg.Wait()
	var rows int
	if err := f.db.QueryRow("SELECT count(*) FROM storage_capacity_samples s JOIN storage_accounts a ON a.id=s.account_id WHERE a.workspace_id=$1", f.ws).Scan(&rows); err != nil || rows != 4 || f.google.calls != 4 {
		t.Fatal(rows, f.google.calls, err)
	}
	// A reading for a connection that was replaced meanwhile is dropped.
	a, err := loadCapacityAccount(t.Context(), f.db, f.ws, f.solo)
	if err != nil {
		t.Fatal(err)
	}
	f.exec("UPDATE storage_accounts SET category_epoch=gen_random_uuid() WHERE id=$1", f.solo)
	a.Checked = a.Checked.Add(time.Hour)
	if err := storeCapacity(t.Context(), f.db, a, capacityReading{Used: 99}); err != nil {
		t.Fatal(err)
	}
	if err := f.db.QueryRow("SELECT count(*) FROM storage_capacity_samples WHERE account_id=$1 AND used_bytes=99", f.solo).Scan(&rows); err != nil || rows != 0 {
		t.Fatal(rows, err)
	}
}

func TestCapacityHoldPostgres(t *testing.T) {
	f := setupCapacity(t)
	ctx := t.Context()
	hold := func(id, account uuid.UUID, bytes int64) error {
		_, err := f.gate.ReserveCapacity(ctx, CapacityHold{ID: id, Workspace: f.ws, Account: account, Bytes: bytes})
		return err
	}
	want := func(got, want error) {
		t.Helper()
		if !errors.Is(got, want) {
			t.Fatalf("got %v want %v", got, want)
		}
	}
	// 15 total - 6 used - 3 reserve leaves room for exactly three times 2 GB.
	ids, errs := make([]uuid.UUID, 6), make([]error, 6)
	var wg sync.WaitGroup
	for i := range ids {
		ids[i] = uuid.New()
		wg.Go(func() { errs[i] = hold(ids[i], f.owner, 2*gib) })
	}
	wg.Wait()
	var kept []uuid.UUID
	for i, err := range errs {
		if err == nil {
			kept = append(kept, ids[i])
		} else {
			want(err, ErrCapacityFull)
		}
	}
	if len(kept) != 3 {
		t.Fatalf("%d of 3 fit: %v", len(kept), errs)
	}
	want(hold(kept[0], f.owner, 2*gib), nil) // a restart does not count twice
	want(f.gate.FinishCapacity(ctx, kept[0], false), nil)
	want(hold(uuid.New(), f.owner, 2*gib+1), ErrCapacityFull)
	want(f.gate.FinishCapacity(ctx, kept[1], true), nil)
	room, err := f.gate.CapacityRoom(ctx, f.ws, f.owner)
	if err != nil || !room.Known || room.Available != 4*gib || room.Pending != 2*gib || room.Identity != "perm-owner" {
		t.Fatalf("%+v %v", room, err)
	}
	want(f.gate.ConfirmCapacity(ctx, kept[2]), nil)
	// Gmail grew into the promised space.
	f.google.set("owner", 11*gib)
	want(f.gate.ConfirmCapacity(ctx, kept[2]), ErrCapacityFull)
	f.google.set("owner", 6*gib)
	f.exec("UPDATE storage_capacity_holds SET expires_at=now() WHERE id=$1", kept[2])
	want(f.gate.ConfirmCapacity(ctx, kept[2]), ErrCapacityHoldGone)
	want(f.gate.ExtendCapacity(ctx, kept[2]), ErrCapacityHoldGone)

	// When only one of two writes still fits, exactly the older one commits.
	older, younger := uuid.New(), uuid.New()
	want(hold(older, f.solo, 5*gib), nil)
	want(hold(younger, f.solo, 5*gib), nil)
	f.google.set("solo", 4*gib)
	want(f.gate.ConfirmCapacity(ctx, younger), ErrCapacityFull)
	want(f.gate.ConfirmCapacity(ctx, older), nil)

	// The alias, and the same Google user in another workspace, share the space.
	f.google.set("editor", 6*gib)
	elsewhere := f.account(f.other, "editor", known(1, 1))
	want(hold(uuid.New(), f.editor, 4*gib), nil)
	want(hold(uuid.New(), f.alias, 3*gib), ErrCapacityFull)
	_, err = f.gate.ReserveCapacity(ctx, CapacityHold{ID: uuid.New(), Workspace: f.other, Account: elsewhere, Bytes: 3 * gib})
	want(err, ErrCapacityFull)

	want(hold(uuid.New(), elsewhere, 1), apperr.ErrNotFound)
	f.exec("UPDATE storage_accounts SET status='revoked' WHERE id=$1", f.alias)
	want(hold(uuid.New(), f.alias, 1), apperr.ErrNotFound)
	f.google.fail = 429
	want(hold(uuid.New(), f.editor, 1), connectors.ErrGoogleQuota)
	f.google.fail = 0

	bucket := uuid.New()
	f.exec(`INSERT INTO storage_accounts(id,organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,status)
 SELECT $1,$2,$3,id,$4,'b','bucket','active' FROM providers WHERE protocol='s3_compatible' LIMIT 1`, bucket, f.org, f.ws, f.uid)
	f.t.Cleanup(func() { f.exec("DELETE FROM storage_accounts WHERE id=$1", bucket) })
	want(hold(uuid.New(), bucket, 900*gib), nil)
	if room, err = f.gate.CapacityRoom(ctx, f.ws, bucket); err != nil || room.Known || room.Kind != "none" || room.Pending != 900*gib {
		t.Fatalf("%+v %v", room, err)
	}
}
