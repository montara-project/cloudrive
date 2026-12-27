package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/repositories"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func TestTransfer702Validation(t *testing.T) {
	src, dst := uuid.New(), uuid.New()
	in := transfer702Input{Target: dst, Key: "folder/file", Destination: "a/b"}
	if !in.valid(src) || in.valid(dst) {
		t.Fatal("account boundary")
	}
	in.Move = true
	if in.valid(src) {
		t.Fatal("missing confirmation")
	}
	in.Confirm = "file"
	if in.valid(src) {
		t.Fatal("wrong confirmation")
	}
	in.Confirm = in.Key
	if !in.valid(src) {
		t.Fatal("valid move rejected")
	}
	for _, key := range []string{"../other", "a//b", "a/..", "/outside", "a\\file"} {
		in.Destination = key
		if in.valid(src) {
			t.Fatal("invalid path", key)
		}
	}
}
func TestTransfer702Isolation(t *testing.T) {
	id := uuid.New()
	owner := transfer702Owner{uuid.New(), uuid.New(), uuid.New()}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	transfers702.Lock()
	transfers702.jobs[id] = &transfer702Job{owner: owner, cancel: cancel, status: transfer702Status{Job: id, State: "running"}}
	transfers702.Unlock()
	defer func() { transfers702.Lock(); delete(transfers702.jobs, id); transfers702.Unlock() }()
	for _, other := range []transfer702Owner{{uuid.New(), owner.ws, owner.account}, {owner.user, uuid.New(), owner.account}, {owner.user, owner.ws, uuid.New()}} {
		if _, e := transfer702Lookup(other, id, true); !errors.Is(e, apperr.ErrNotFound) || ctx.Err() != nil {
			t.Fatal("cross-user cancel", e)
		}
	}
	if s, e := transfer702Lookup(owner, id, false); s.Job != id || e != nil || ctx.Err() != nil {
		t.Fatal("status", e)
	}
	if _, e := transfer702Lookup(owner, id, true); e != nil || ctx.Err() == nil {
		t.Fatal("cancel", e)
	}
}

func TestTransfer702HTTP(t *testing.T) {
	for _, mode := range []string{"unrelated", "revoke", "root", "settings", "workspace"} {
		t.Run(mode, func(t *testing.T) { testTransfer702HTTP(t, mode) })
	}
}

func testTransfer702HTTP(t *testing.T, mode string) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	exec := func(q string, args ...any) {
		t.Helper()
		if _, e := db.Exec(q, args...); e != nil {
			t.Fatal(e)
		}
	}
	exec(`CREATE TABLE workspaces(id TEXT,organization_id TEXT,name TEXT,slug TEXT,description TEXT,created_by TEXT,deleted_at TIMESTAMP,created_at TIMESTAMP,updated_at TIMESTAMP);
 CREATE TABLE organization_members(id TEXT,organization_id TEXT,user_id TEXT,role TEXT,created_at TIMESTAMP,updated_at TIMESTAMP);
 CREATE TABLE providers(id TEXT,slug TEXT,protocol TEXT,is_active BOOLEAN,deleted_at TIMESTAMP);
 CREATE TABLE storage_accounts(id TEXT,workspace_id TEXT,provider_id TEXT,display_name TEXT,account_email TEXT,settings TEXT,status TEXT,deleted_at TIMESTAMP);
 INSERT INTO providers VALUES('p','local','local',TRUE,NULL);`)
	uid, org, ws, src, dst := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	exec("INSERT INTO workspaces VALUES(?,?,'test','test',NULL,?,NULL,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", ws, org, uid)
	exec("INSERT INTO organization_members VALUES(?,?,?,'member',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", uuid.New(), org, uid)
	root := t.TempDir()
	t.Setenv("LOCAL_STORAGE_ROOT", root)
	for _, id := range []uuid.UUID{src, dst} {
		exec("INSERT INTO storage_accounts VALUES(?,?,'p','fixture','','{}','active',NULL)", id, ws)
		if err = os.Mkdir(root+"/"+id.String(), 0700); err != nil {
			t.Fatal(err)
		}
	}
	if err = os.WriteFile(root+"/"+src.String()+"/file", []byte("abc"), 0600); err != nil {
		t.Fatal(err)
	}
	var changed atomic.Bool
	application := &app.Application{DB: db, Connectors: &connectors.Registry{Credentials: func(_ context.Context, id uuid.UUID) ([]byte, error) {
		if changed.Load() && mode == "root" && id == dst {
			return []byte(`{"subfolder":"other"}`), nil
		}
		return []byte(fmt.Sprintf(`{"subfolder":"%s"}`, id)), nil
	}}}
	application.Repositories = repositories.New(application.Config.App, db, nil)
	h := s3GatewayHandler{app: application}
	api := fiber.New(fiber.Config{ErrorHandler: func(c fiber.Ctx, e error) error { status, _ := apperr.From(e); return c.SendStatus(status) }})
	api.Use(func(c fiber.Ctx) error {
		if c.Get("Authorization") != "" {
			lib.ContextSetUID(c, uid)
		}
		return c.Next()
	})
	api.Post("/:wsId/:accountId/start", h.Transfer702("start"))
	api.Get("/:wsId/:accountId/status", h.Transfer702("status"))
	call := func(method, suffix, body string, want int) transfer702Status {
		t.Helper()
		req := httptest.NewRequest(method, "/"+ws.String()+"/"+src.String()+"/"+suffix, strings.NewReader(body))
		if want != 401 {
			req.Header.Set("Authorization", "synthetic")
		}
		resp, e := api.Test(req)
		if e != nil {
			t.Fatal(e)
		}
		defer resp.Body.Close()
		if resp.StatusCode != want {
			t.Fatalf("got %d want %d", resp.StatusCode, want)
		}
		var result struct{ Data transfer702Status }
		if want == 200 {
			if e = json.NewDecoder(resp.Body).Decode(&result); e != nil {
				t.Fatal(e)
			}
		}
		return result.Data
	}
	move := fmt.Sprintf(`{"target":"%s","move":true,"confirm":"file","key":"file"}`, dst)
	call("POST", "start", move, 401)
	call("POST", "start", move, 403)
	exec("UPDATE organization_members SET role='admin'")
	call("POST", "start", move, 403)
	exec("UPDATE organization_members SET role='owner'")
	exec("UPDATE storage_accounts SET status='disabled' WHERE id=?", dst)
	call("POST", "start", move, 404)
	exec("UPDATE storage_accounts SET status='active',workspace_id=? WHERE id=?", uuid.New(), dst)
	call("POST", "start", move, 404)
	exec("UPDATE storage_accounts SET workspace_id=? WHERE id=?", ws, dst)
	if err = os.Mkdir(root+"/other", 0700); err != nil {
		t.Fatal(err)
	}
	// Rebuild both editors once the verified copy is visible. Simulate
	// account changes or a demotion before the next removal authorization.
	application.Connectors.Version = func() int64 {
		if _, e := os.Stat(root + "/" + dst.String() + "/file"); e == nil && changed.CompareAndSwap(false, true) {
			application.AccountsChanged()
			var e error
			switch mode {
			case "revoke":
				_, e = db.Exec("UPDATE organization_members SET role='admin'")
			case "settings":
				_, e = db.Exec("UPDATE storage_accounts SET settings='{} ' WHERE id=?", src)
			case "workspace":
				_, e = db.Exec("UPDATE storage_accounts SET workspace_id=? WHERE id=?", uuid.New(), src)
			}
			if e != nil {
				t.Error(e)
			}
		}
		return application.AccountsVersion()
	}
	status := call("POST", "start", move, 200)
	for i := 0; i < 100 && status.State == "running"; i++ {
		time.Sleep(10 * time.Millisecond)
		status = call("GET", "status?job="+status.Job.String(), "", 200)
	}
	if !changed.Load() {
		t.Fatal("no registry change")
	}
	if mode != "unrelated" {
		if status.State != "failed" {
			t.Fatalf("expected denial, got %+v", status)
		}
		if data, e := os.ReadFile(root + "/" + src.String() + "/file"); e != nil || string(data) != "abc" {
			t.Fatal("source lost", e)
		}
		return
	}
	if status.State != "done" {
		t.Fatalf("status %+v", status)
	}
	if data, e := os.ReadFile(root + "/" + dst.String() + "/file"); e != nil || string(data) != "abc" {
		t.Fatal(e)
	}
}
