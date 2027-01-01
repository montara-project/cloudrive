package handlers

import (
	"bytes"
	"errors"
	"io"
	"math/rand/v2"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func randomBytes(n int) []byte {
	b := make([]byte, n)
	r := rand.NewChaCha8([32]byte{1})
	r.Read(b)
	return b
}

func once(step string, status int, reason string, after bool) func(string, string) (int, string, bool) {
	done := false
	return func(s, _ string) (int, string, bool) {
		if done || s != step {
			return 0, "", false
		}
		done = true
		return status, reason, after
	}
}

func TestPickPoolAccount(t *testing.T) {
	n := func(v int64) *int64 { return &v }
	a, b, c, d := poolUploadAccount{ID: uuid.New(), Identity: "a", Free: n(100)}, poolUploadAccount{ID: uuid.New(), Identity: "b", Free: n(90)}, poolUploadAccount{ID: uuid.New(), Identity: "c"}, poolUploadAccount{ID: uuid.New(), Identity: "a", Free: n(100)}
	list := []poolUploadAccount{c, a, b, d, {ID: uuid.New(), Free: n(999)}}
	for _, tc := range []struct {
		tried    []uuid.UUID
		reserved map[string]int64
		size     int64
		want     uuid.UUID
	}{
		{nil, nil, 10, a.ID},
		{nil, map[string]int64{"a": 20}, 10, b.ID},
		{[]uuid.UUID{a.ID}, nil, 10, b.ID}, // the alias d must not be used either
		{nil, nil, 95, a.ID},
		{nil, nil, 101, c.ID},                               // unknown only as a last resort
		{nil, map[string]int64{"a": 100, "b": 90}, 0, c.ID}, // full accounts get no file, not even an empty one
	} {
		if got := pickPoolAccount(list, tc.tried, tc.reserved, tc.size); got == nil || got.ID != tc.want {
			t.Errorf("%+v got %+v", tc, got)
		}
	}
	if pickPoolAccount(list[1:3], nil, nil, 101) != nil {
		t.Error("too large")
	}
}

func TestFailoverReasonKeepsRateLimitApart(t *testing.T) {
	if failoverReason(connectors.ErrPoolStorageFull) != "quota" || failoverReason(connectors.ErrGoogleQuota) == "quota" {
		t.Fatal("a rate limit is not a full drive")
	}
}

// The server streams bodies, and only the first bytes are read ahead.
func TestReadPoolChunkStreams(t *testing.T) {
	api := fiber.New(fiber.Config{StreamRequestBody: true, BodyLimit: 2 * mib})
	api.Put("/", func(c fiber.Ctx) error {
		chunk, err := readPoolChunk(c)
		if err != nil {
			return c.SendStatus(400)
		}
		return c.SendString(strconv.Itoa(len(chunk)))
	})
	for size, want := range map[int]string{0: "0", 9: "9", poolChunkMax: strconv.Itoa(poolChunkMax), poolChunkMax + 1: ""} {
		res, err := api.Test(httptest.NewRequest("PUT", "/", bytes.NewReader(randomBytes(size))))
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(res.Body)
		if want == "" && res.StatusCode != 400 || want != "" && string(body) != want {
			t.Errorf("%d bytes: %d %s", size, res.StatusCode, body)
		}
	}
}

func TestPoolUploadPostgres(t *testing.T) {
	f := setupUploads(t)
	data := randomBytes(5*mib/2 + 7)
	key := uuid.New()
	u := f.start(key, "big.bin", len(data))
	if u.status != 201 || u.Offset != 0 {
		t.Fatalf("%+v", u)
	}
	var sealed string
	if err := f.db.QueryRow("SELECT session FROM storage_pool_uploads WHERE id=$1", u.ID).Scan(&sealed); err != nil || sealed == "" || strings.Contains(sealed, "upload_id") {
		t.Fatal("session is not sealed", err)
	}
	if again := f.start(key, "big.bin", len(data)); again.status != 200 || again.ID != u.ID {
		t.Fatalf("replay %+v", again)
	}
	if bad := f.start(key, "other.bin", 1); bad.code != "idempotency_mismatch" {
		t.Fatalf("%+v", bad)
	}
	if bad := f.chunk(u.ID, data, mib); bad.code != "offset_mismatch" || bad.Offset != 0 {
		t.Fatalf("%+v", bad)
	}
	if bad := f.do(f.ws, "PUT", "/"+u.ID.String()+"/chunk?offset=0", data[:9]); bad.code != "invalid_chunk" {
		t.Fatalf("%+v", bad)
	}
	if bad := f.do(f.other, "GET", "/"+u.ID.String(), nil); bad.status != 404 {
		t.Fatalf("other workspace %+v", bad)
	}
	// Another admin can see and end an upload, but not add to it.
	me, admin := f.uid, uuid.New()
	f.exec("INSERT INTO users(id,email,first_name) VALUES($1,$2,'Test')", admin, admin.String()+"@example.invalid")
	f.t.Cleanup(func() { f.exec("DELETE FROM users WHERE id=$1", admin) })
	f.exec("INSERT INTO organization_members(organization_id,user_id,role) VALUES($1,$2,'admin')", f.org, admin)
	f.uid = admin
	if a, b := f.do(f.ws, "GET", "/"+u.ID.String(), nil), f.chunk(u.ID, data, 0); a.status != 200 || b.status != 404 {
		t.Fatal(a, b)
	}
	f.uid = me
	// Google stores only part of a chunk.
	f.google.keep = func(n int) int { f.google.keep = nil; return n / 4 }
	if u = f.chunk(u.ID, data, 0); u.Offset != mib/4 {
		t.Fatalf("partial %+v", u)
	}
	u = f.send(u, data)
	f.check(u, "completed", "", f.editor, 1, "started,completed")
	if file := f.google.files[*u.File]; !bytes.Equal(file.data, data) || file.parent != "root1" || file.owner != "editor" {
		t.Fatal("wrong file")
	}
	if done := f.chunk(u.ID, data, 0); done.code != "finished" {
		t.Fatalf("%+v", done)
	}
	if dup := f.start(uuid.New(), "big.bin", 4); dup.code != "name_exists" {
		t.Fatalf("%+v", dup)
	}
	empty := f.send(f.start(uuid.New(), "empty", 0), nil)
	f.check(empty, "completed", "", f.editor, 2, "started,completed")
	// A member loses every upload route at once.
	open := f.start(uuid.New(), "role", 5)
	f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
	before := len(f.google.log)
	for _, r := range []uploadView{f.start(uuid.New(), "x", 1), f.chunk(open.ID, []byte("12345"), 0), f.do(f.ws, "GET", "/"+open.ID.String(), nil), f.do(f.ws, "POST", "/"+open.ID.String()+"/cancel", nil)} {
		if r.status != 403 {
			t.Fatalf("member got %+v", r)
		}
	}
	if len(f.google.log) != before {
		t.Fatal("Google was called for a member")
	}
}

func TestPoolUploadFailuresPostgres(t *testing.T) {
	data := randomBytes(mib + 9)
	last := int64(mib)
	full := func(user string) func(string, string) (int, string, bool) {
		return func(step, u string) (int, string, bool) {
			if step == "send" && u == user {
				return 403, "storageQuotaExceeded", false
			}
			return 0, "", false
		}
	}
	for _, tc := range []struct {
		name string
		run  func(t *testing.T, f *uploadFixture, u uploadView)
	}{
		{"full before commit", func(t *testing.T, f *uploadFixture, u uploadView) {
			u = f.chunk(u.ID, data, 0)
			f.google.fault = full("editor")
			if u = f.chunk(u.ID, data, last); u.Offset != 0 || u.Failovers != 1 || *u.Account != f.owner {
				t.Fatalf("%+v", u)
			}
			f.check(f.send(u, data), "completed", "", f.owner, 1, "started,failover:quota,started,completed")
		}},
		{"everyone full", func(t *testing.T, f *uploadFixture, u uploadView) {
			f.google.fault = func(step, _ string) (int, string, bool) {
				return map[bool]int{true: 403}[step == "send"], "storageQuotaExceeded", false
			}
			f.check(f.send(u, data), "failed", "no_capacity", f.owner, 0, "started,failover:quota,started,failover:quota,failed:no_capacity")
		}},
		{"response lost after commit", func(t *testing.T, f *uploadFixture, u uploadView) {
			u = f.chunk(u.ID, data, 0)
			f.google.fault = once("send", -1, "", true)
			if u = f.chunk(u.ID, data, last); u.status != 502 || u.State != "uploading" || u.Offset != last {
				t.Fatalf("%+v", u)
			}
			f.check(f.send(u, data), "completed", "", f.editor, 1, "started,completed")
		}},
		{"response lost before commit", func(t *testing.T, f *uploadFixture, u uploadView) {
			f.google.fault = once("send", 503, "", true)
			if u = f.chunk(u.ID, data, 0); u.status != 502 || u.Offset != 0 {
				t.Fatalf("%+v", u)
			}
			f.google.fault = nil
			if u = f.chunk(u.ID, data, 0); u.Offset != last { // counted once, not sent twice
				t.Fatalf("%+v", u)
			}
			f.check(f.send(u, data), "completed", "", f.editor, 1, "started,completed")
		}},
		{"verification unavailable", func(t *testing.T, f *uploadFixture, u uploadView) {
			f.google.fault = once("file", 500, "", false)
			u = f.chunk(f.chunk(u.ID, data, 0).ID, data, last)
			if u.status != 502 || u.State != "uploading" {
				t.Fatalf("%+v", u)
			}
			f.check(f.send(u, data), "completed", "", f.editor, 1, "started,completed")
		}},
		{"rate limit while sending", func(t *testing.T, f *uploadFixture, u uploadView) {
			f.google.fault = once("send", 403, "userRateLimitExceeded", false)
			if u = f.chunk(u.ID, data, 0); u.status != 429 || u.code != "provider_busy" || u.Failovers != 0 {
				t.Fatalf("%+v", u)
			}
			f.check(f.send(u, data), "completed", "", f.editor, 1, "started,completed")
		}},
		{"wrong checksum", func(t *testing.T, f *uploadFixture, u uploadView) {
			u = f.chunk(u.ID, data, 0)
			for _, s := range f.google.sessions {
				s.file.data[3] ^= 1
			}
			u = f.chunk(u.ID, data, last)
			f.check(u, "failed", "verification_failed", f.editor, 1, "started,failed:verification_failed")
			if u.File == nil {
				t.Fatal("the user must be told which file to check")
			}
		}},
		{"session expired", func(t *testing.T, f *uploadFixture, u uploadView) {
			clear(f.google.sessions)
			f.check(f.send(f.chunk(u.ID, data, 0), data), "completed", "", f.editor, 1, "started,failover:session_expired,started,completed")
		}},
		{"session lost after last byte", func(t *testing.T, f *uploadFixture, u uploadView) {
			u = f.chunk(u.ID, data, 0)
			f.google.fault = once("send", -1, "", false)
			u = f.chunk(u.ID, data, last)
			clear(f.google.sessions)
			f.check(f.send(u, data), "failed", "unconfirmed", f.editor, 0, "started,failed:unconfirmed")
		}},
		{"account disconnected", func(t *testing.T, f *uploadFixture, u uploadView) {
			u = f.chunk(u.ID, data, 0)
			f.exec("UPDATE storage_accounts SET status='revoked' WHERE id=$1", f.editor)
			sent := strings.Count(strings.Join(f.google.log, ","), "editor:")
			f.check(f.send(u, data), "completed", "", f.owner, 1, "started,failover:disconnected,started,completed")
			if strings.Count(strings.Join(f.google.log, ","), "editor:") != sent {
				t.Fatal("used a revoked account")
			}
		}},
		{"disconnected after last byte", func(t *testing.T, f *uploadFixture, u uploadView) {
			u = f.chunk(u.ID, data, 0)
			f.google.fault = once("send", -1, "", true)
			u = f.chunk(u.ID, data, last)
			f.exec("UPDATE storage_accounts SET status='revoked' WHERE id=$1", f.editor)
			f.check(f.send(u, data), "failed", "unconfirmed", f.editor, 1, "started,failed:unconfirmed")
		}},
		{"cancel", func(t *testing.T, f *uploadFixture, u uploadView) {
			u = f.chunk(u.ID, data, 0)
			for range 2 {
				u = f.do(f.ws, "POST", "/"+u.ID.String()+"/cancel", nil)
				f.check(u, "canceled", "", f.editor, 0, "started,canceled")
			}
			if len(f.google.sessions) != 0 {
				t.Fatal("session kept")
			}
		}},
		{"cancel after commit", func(t *testing.T, f *uploadFixture, u uploadView) {
			u = f.chunk(u.ID, data, 0)
			f.google.fault = once("send", -1, "", true)
			u = f.chunk(u.ID, data, last)
			f.check(f.do(f.ws, "POST", "/"+u.ID.String()+"/cancel", nil), "completed", "", f.editor, 1, "started,completed")
		}},
		{"same chunk in parallel", func(t *testing.T, f *uploadFixture, u uploadView) {
			var wg sync.WaitGroup
			for range 4 {
				wg.Go(func() { f.chunk(u.ID, data, 0) })
			}
			wg.Wait()
			u = f.do(f.ws, "GET", "/"+u.ID.String(), nil)
			f.check(f.send(u, data), "completed", "", f.editor, 1, "started,completed")
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := setupUploads(t)
			u := f.start(uuid.New(), "file.bin", len(data))
			if u.status != 201 {
				t.Fatalf("%+v", u)
			}
			tc.run(t, f, u)
		})
	}
}

func TestPoolUploadStartPostgres(t *testing.T) {
	f := setupUploads(t)
	data := []byte("hello")
	key := uuid.New()
	f.google.fault = once("start", 429, "rateLimitExceeded", false)
	u := f.start(key, "limited", len(data))
	if u.status != 429 || u.code != "provider_busy" || u.State != "uploading" || u.Failovers != 0 {
		t.Fatalf("%+v", u)
	}
	u = f.start(key, "limited", len(data))
	f.check(f.send(u, data), "completed", "", f.editor, 1, "started,completed")

	// Members that Google is limiting right now are not proof of a full pool.
	f.drive.users[f.owner].err, f.drive.users[f.editor].err = connectors.ErrGoogleQuota, connectors.ErrGoogleQuota
	if u = f.start(uuid.New(), "busy", 5); u.status != 429 || u.code != "provider_busy" {
		t.Fatalf("%+v", u)
	}
	f.drive.users[f.owner].err, f.drive.users[f.editor].err = nil, nil

	f.google.fault = func(step, user string) (int, string, bool) {
		if step == "start" && user == "editor" {
			return 403, "storageQuotaExceeded", false
		}
		return 0, "", false
	}
	u = f.start(uuid.New(), "full", len(data))
	f.check(f.send(u, data), "completed", "", f.owner, 2, "failover:quota,started,completed")
	f.google.fault = nil

	if u = f.start(uuid.New(), "huge", 95*mib); u.status != 507 || u.code != "no_capacity" || u.State != "failed" {
		t.Fatalf("%+v", u)
	}
	// Two parallel uploads cannot both reserve the same free space.
	var wg sync.WaitGroup
	got := make([]uploadView, 2)
	for i := range got {
		wg.Go(func() { got[i] = f.start(uuid.New(), []string{"p1", "p2"}[i], 80*mib) })
	}
	wg.Wait()
	if got[0].status+got[1].status != 201+507 {
		t.Fatalf("%+v", got)
	}
	for _, g := range got {
		if g.status == 201 {
			f.do(f.ws, "POST", "/"+g.ID.String()+"/cancel", nil)
		}
	}
	key = uuid.New()
	for i := range got {
		wg.Go(func() { got[i] = f.start(key, "twin", 5) })
	}
	wg.Wait()
	var rows int
	if err := f.db.QueryRow("SELECT count(*) FROM storage_pool_uploads WHERE idempotency_key=$1", key).Scan(&rows); err != nil || rows != 1 {
		t.Fatal(rows, err, got)
	}
	twin := f.start(key, "twin", 5)
	if other := f.start(uuid.New(), "twin", 5); other.code != "name_exists" {
		t.Fatalf("%+v", other)
	}
	f.exec("UPDATE storage_pool_uploads SET updated_at=now()-interval '3 minutes' WHERE id=$1", twin.ID)
	if other := f.start(uuid.New(), "twin", 5); other.status != 201 {
		t.Fatalf("%+v", other)
	}
	if old := f.do(f.ws, "GET", "/"+twin.ID.String(), nil); old.State != "failed" || old.Reason != "expired" {
		t.Fatalf("%+v", old)
	}
	for _, body := range []string{`{}`, `{"idempotency_key":"` + key.String() + `","name":"a/b","size":1}`, `{"idempotency_key":"` + key.String() + `","name":"a","size":-1}`} {
		if bad := f.do(f.ws, "POST", "", []byte(body)); bad.code != "invalid_request" {
			t.Fatalf("%+v", bad)
		}
	}
	native := poolUploadInput{Mime: "application/vnd.google-apps.document"}
	native.valid()
	if native.Mime != "application/octet-stream" {
		t.Fatal("would be converted")
	}
	// A worker that lost its lease must not write.
	row, err := (&poolUploads{db: f.db}).load(t.Context(), f.ws, f.uid, f.pool, twin.ID)
	if err != nil {
		t.Fatal(err)
	}
	row.lease = uuid.New()
	if err := (&poolUploads{db: f.db}).save(t.Context(), row, nil); !errors.Is(err, errPoolUploadBusy) {
		t.Fatal(err)
	}
}

// The session URI outlives access changes, so the last chunk needs a live check.
func TestPoolUploadLastChunkPostgres(t *testing.T) {
	data := randomBytes(mib + 9)
	for _, tc := range []struct {
		name          string
		change        func(f *uploadFixture)
		state, reason string
		owner         bool
		files         int
		history       string
	}{
		{"subfolder moved out", func(f *uploadFixture) { f.drive.files["sub"].parent = "mydrive" }, "failed", "access_denied", false, 0, "started,failover:ineligible,failed:access_denied"},
		{"root moved to another owner", func(f *uploadFixture) { f.drive.files["root1"].owner = "stranger" }, "failed", "access_denied", false, 0, "started,failover:ineligible,failed:access_denied"},
		{"editor became reader", func(f *uploadFixture) { f.drive.files["sub"].access = map[string]string{"editor": "reader"} }, "completed", "", true, 1, "started,failover:ineligible,started,completed"},
		{"account is another user", func(f *uploadFixture) { f.drive.users[f.editor].id = "solo" }, "completed", "", true, 1, "started,failover:ineligible,started,completed"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := setupUploads(t)
			u := f.chunk(f.start(uuid.New(), "file.bin", len(data), "sub").ID, data, 0)
			tc.change(f)
			account := f.editor
			if tc.owner {
				account = f.owner
			}
			f.check(f.send(u, data), tc.state, tc.reason, account, tc.files, tc.history)
			for _, file := range f.google.files {
				if file.owner != "owner" || file.parent != "sub" {
					t.Fatalf("written outside the grant: %+v", file)
				}
			}
		})
	}
	t.Run("unclear check", func(t *testing.T) {
		f := setupUploads(t)
		u := f.chunk(f.start(uuid.New(), "file.bin", len(data)).ID, data, 0)
		f.drive.users[f.editor].err = connectors.ErrGoogleQuota
		if r := f.chunk(u.ID, data, u.Offset); r.status != 429 || r.State != "uploading" || r.Offset != u.Offset || r.Failovers != 0 {
			t.Fatalf("%+v", r)
		}
		f.drive.users[f.editor].err = nil
		f.check(f.send(u, data), "completed", "", f.editor, 1, "started,completed")
	})
	t.Run("moved after an unanswered last chunk", func(t *testing.T) {
		f := setupUploads(t)
		u := f.chunk(f.start(uuid.New(), "file.bin", len(data), "sub").ID, data, 0)
		f.google.fault = once("send", -1, "", true)
		u = f.chunk(u.ID, data, u.Offset)
		f.drive.files["sub"].parent = "mydrive"
		// Google already has the file: report it, never write a second one.
		f.check(f.send(u, data), "completed", "", f.editor, 1, "started,completed")
	})
}

func TestPoolUploadNameRacePostgres(t *testing.T) {
	f := setupUploads(t)
	row := func(state, reason, md5, idle string) func() {
		return func() {
			f.exec(`INSERT INTO storage_pool_uploads(pool_id,user_id,idempotency_key,request_hash,folder_id,name,size,mime_type,state,reason,final_md5,updated_at,finished_at)
 VALUES($1,$2,gen_random_uuid(),'','root1','twin',1,'text/plain',$3,$4,$5,now()-$6::interval,CASE WHEN $3='uploading' THEN NULL ELSE clock_timestamp() END)`, f.pool, f.uid, state, reason, md5, idle)
		}
	}
	for _, tc := range []struct {
		name   string
		rival  func()
		during bool // the rival acts between the name check and the insert
		want   int
	}{
		{"finished during the check", row("completed", "", "x", "0"), true, 409},
		{"unconfirmed during the check", row("failed", "unconfirmed", "x", "0"), true, 409},
		{"finished before the check", row("completed", "", "x", "0"), false, 201}, // Google decides
		{"canceled during the check", row("canceled", "", "", "0"), true, 201},
		{"idle with unanswered last byte", row("uploading", "", "x", "10 minutes"), false, 409},
		{"idle before the last byte", row("uploading", "", "", "10 minutes"), false, 201},
		{"abandoned for a day", row("uploading", "", "", "25 hours"), false, 201},
	} {
		f.exec("DELETE FROM storage_pool_uploads WHERE pool_id=$1", f.pool)
		f.google.fault = nil
		if tc.during {
			f.google.fault = func(step, _ string) (int, string, bool) {
				if step == "name" {
					tc.rival()
				}
				return 0, "", false
			}
		} else {
			tc.rival()
		}
		if u := f.start(uuid.New(), "twin", 1); u.status != tc.want || tc.want == 409 && u.code != "name_exists" {
			t.Errorf("%s: %+v", tc.name, u)
		}
	}
}
