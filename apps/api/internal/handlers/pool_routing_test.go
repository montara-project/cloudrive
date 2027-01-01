package handlers

import (
	"slices"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func TestPoolRoutingPick(t *testing.T) {
	n := func(v int64) *int64 { return &v }
	big := poolUploadAccount{ID: uuid.New(), Identity: "big", Free: n(100)}
	small := poolUploadAccount{ID: uuid.New(), Identity: "small", Free: n(20)}
	open := poolUploadAccount{ID: uuid.New(), Identity: "open"} // no limit
	alias := poolUploadAccount{ID: uuid.New(), Identity: "small", Free: n(20)}
	list := []poolUploadAccount{big, small, open, alias}
	route := func(min int64, types ...string) poolRouting {
		return poolRouting{Strategy: "size_route", Accounts: []uuid.UUID{small.ID}, MinSize: min, Types: types}
	}
	order := poolRouting{Strategy: "priority", Accounts: []uuid.UUID{uuid.New(), small.ID, open.ID}}
	for name, tc := range map[string]struct {
		r    poolRouting
		u    poolUpload
		want uuid.UUID
	}{
		"default":                 {poolRouting{Strategy: "most_free"}, poolUpload{Size: 10}, big.ID},
		"no saved value":          {poolRouting{}, poolUpload{Size: 10}, big.ID},
		"skips a former member":   {order, poolUpload{Size: 10}, small.ID},
		"next in order when full": {order, poolUpload{Size: 50}, open.ID},
		"tried alias":             {poolRouting{Strategy: "priority", Accounts: []uuid.UUID{small.ID}}, poolUpload{Size: 10, Tried: []uuid.UUID{alias.ID}}, big.ID},
		"large enough":            {route(15), poolUpload{Size: 15}, small.ID},
		"too small":               {route(15), poolUpload{Size: 14}, big.ID},
		"no room falls back":      {route(15), poolUpload{Size: 30}, big.ID},
		"extension":               {route(0, "mp4"), poolUpload{Name: "A.MP4", Size: 1}, small.ID},
		"not a suffix":            {route(0, "mp4"), poolUpload{Name: "xmp4", Size: 1}, big.ID},
		"mime group":              {route(0, "video/*"), poolUpload{Mime: "video/webm", Size: 1}, small.ID},
		"other type":              {route(0, "video/*", "image/png"), poolUpload{Mime: "image/jpeg", Size: 99}, big.ID},
	} {
		if got := tc.r.pick(list, &tc.u, nil); got == nil || got.ID != tc.want {
			t.Errorf("%s: %+v", name, got)
		}
	}
}

func TestPoolRoutingUploadPostgres(t *testing.T) {
	f := setupUploads(t)
	path := "/" + f.pool.String()
	save := func(r fiber.Map, status int) (p poolView) {
		t.Helper()
		if status == 200 {
			f.call("PATCH", path, fiber.Map{"upload_routing": r}, status, &p)
			return p
		}
		f.call("PATCH", path, fiber.Map{"upload_routing": r}, status, nil)
		return p
	}
	target := func(name string, size int) uuid.UUID {
		t.Helper()
		u := f.start(uuid.New(), name, size)
		if u.State != "uploading" || u.Account == nil {
			t.Fatalf("%+v", u)
		}
		return *u.Account
	}
	var p poolView
	f.call("GET", path, nil, 200, &p)
	if p.Routing.Strategy != "most_free" || target("a.txt", 5) != f.editor {
		t.Fatalf("the default must stay: %+v", p.Routing)
	}
	p = save(fiber.Map{"strategy": "priority", "account_ids": []uuid.UUID{f.owner, f.editor}, "min_size_bytes": 7}, 200)
	if !slices.Equal(p.Routing.Accounts, []uuid.UUID{f.owner, f.editor}) || p.Routing.MinSize != 0 {
		t.Fatalf("%+v", p.Routing)
	}
	if target("b.txt", 5) != f.owner || target("c.txt", 50*mib) != f.editor {
		t.Fatal("priority must win while the file fits")
	}
	p = save(fiber.Map{"strategy": "size_route", "account_ids": []uuid.UUID{f.owner}, "min_size_bytes": 10 * mib, "file_types": []string{" .LOG "}}, 200)
	if !slices.Equal(p.Routing.Types, []string{"log"}) {
		t.Fatalf("%+v", p.Routing)
	}
	if target("d.log", 5) != f.owner || target("e.txt", 11*mib) != f.owner {
		t.Fatal("a matching file must go to the target")
	}
	// A name change keeps the routing.
	f.call("PATCH", path, fiber.Map{"name": "Renamed"}, 200, &p)
	if p.Routing.Strategy != "size_route" {
		t.Fatalf("%+v", p.Routing)
	}
	save(fiber.Map{"strategy": "priority", "account_ids": []uuid.UUID{f.solo}}, 422)
	save(fiber.Map{"strategy": "priority"}, 400)
	save(fiber.Map{"strategy": "size_route", "account_ids": []uuid.UUID{f.owner}}, 400)
	save(fiber.Map{"strategy": "size_route", "account_ids": []uuid.UUID{f.owner}, "file_types": []string{"a%b"}}, 400)
	save(fiber.Map{"strategy": "random"}, 400)
}
