package handlers

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func TestVirtualSessions(t *testing.T) {
	f := setupEngine(t)
	h := virtualAPI{app: f.placeFixture.app, open: func(context.Context, *app.Application, uuid.UUID, uuid.UUID) (connectors.Connector, error) {
		return f.virtualEngine, nil
	}}
	h.register(f.api, func(c fiber.Ctx) error { return c.Next() })
	base := "/" + f.placeFixture.ws.String() + "/virtual-pools/" + f.virtualEngine.pool.String() + "/uploads"
	call := func(method, suffix, body, offset string, status int) virtualSession {
		t.Helper()
		req := httptest.NewRequest(method, base+suffix, strings.NewReader(body))
		req.Header.Set("Upload-Offset", offset)
		res, err := f.api.Test(req, fiber.TestConfig{Timeout: 0})
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var out struct {
			Data    virtualSession
			Message string
		}
		_ = json.NewDecoder(res.Body).Decode(&out)
		if res.StatusCode != status {
			t.Fatalf("%s %s: got %d want %d %s", method, suffix, res.StatusCode, status, out.Message)
		}
		return out.Data
	}
	input := func() string { return `{"key":"test","size":1048577,"idempotency_key":"` + uuid.NewString() + `"}` }
	body := input()
	s := call("POST", "", body, "", 200)
	if s.ID == uuid.Nil || call("POST", "", body, "", 200).ID != s.ID {
		t.Fatal("duplicate session")
	}
	id := "/" + s.ID.String()
	chunk := id + "/chunk"
	call("PUT", chunk, "a", "", 400)
	call("PUT", chunk, "a", "1", 409)
	call("PUT", chunk, "a", "0", 400)
	data := strings.Repeat("a", 1<<20)
	f.exec("UPDATE virtual_upload_sessions SET lease=gen_random_uuid(),lease_until=now()+interval '1 minute' WHERE id=$1", s.ID)
	call("PUT", chunk, data, "0", 423)
	f.exec("UPDATE virtual_upload_sessions SET lease_until=now()-interval '1 minute' WHERE id=$1", s.ID)
	call("PUT", chunk, data, "0", 200)
	f.restart()
	if call("GET", id, "", "", 200).Sent != 1<<20 {
		t.Fatal("lost offset")
	}
	f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
	call("PUT", chunk, "b", "1048576", 403)
	f.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1", f.org)
	if call("PUT", chunk, "b", "1048576", 200).State != "completed" || f.text("test") != data+"b" {
		t.Fatal("incomplete")
	}
	if call("POST", "", body, "", 200).State != "completed" {
		t.Fatal("lost final response")
	}
	for _, stale := range []bool{false, true} {
		next := call("POST", "", input(), "", 200)
		url := "/" + next.ID.String()
		call("PUT", url+"/chunk", data, "0", 200)
		if stale {
			f.exec("UPDATE virtual_upload_sessions SET updated_at=now()-interval '25 hours' WHERE id=$1", next.ID)
			if err := sweepVirtual(t.Context(), f.placeFixture.app); err != nil {
				t.Fatal(err)
			}
			call("GET", url, "", "", 404)
		} else if call("DELETE", url, "", "", 200).State != "canceled" {
			t.Fatal("not canceled")
		}
	}
	f.removeDue()
	f.settled(2)
	conflict := strings.Replace(input(), "1048577", "1", 1)
	url := "/" + call("POST", "", conflict, "", 200).ID.String() + "/chunk"
	call("PUT", url, "c", "0", 409)
	if f.text("test") != data+"b" {
		t.Fatal("overwrote existing key")
	}
	call("POST", "", strings.Replace(conflict, "{", `{"replace":true,`, 1), "", 200)
	call("PUT", url, "", "1", 200)
	if f.text("test") != "c" {
		t.Fatal("replacement failed")
	}
	empty := strings.NewReplacer("1048577", "0", "test", "empty").Replace(input())
	url = "/" + call("POST", "", empty, "", 200).ID.String() + "/chunk"
	call("PUT", url, "", "0", 200)
	if f.text("empty") != "" {
		t.Fatal("expected empty file")
	}
}
