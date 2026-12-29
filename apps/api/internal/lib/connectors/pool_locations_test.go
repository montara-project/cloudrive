package connectors

import (
	"net/http"
	"testing"
)

func TestPoolLocations(t *testing.T) {
	link := func(id, target string) poolJSON {
		return poolFixture(id, poolJSON{"name": "Campaign assets", "mimeType": shortcutMime, "shortcutDetails": poolJSON{"targetId": target, "targetMimeType": folderMime}})
	}
	replies := map[string]any{
		"/about":      poolJSON{"user": poolJSON{"permissionId": "p1"}},
		"/files/root": poolJSON{"id": "rootID"},
		"/files/pool": poolFixture("pool", poolJSON{"parents": []string{"rootID"}}),
		"/files/top":  poolFixture("top", poolJSON{"name": "Projects", "parents": []string{"rootID"}}),
		"/files": func(r *http.Request) (*http.Response, error) {
			if r.URL.Query().Get("pageToken") == "" {
				return driveReply(200, `{"nextPageToken":"next"}`)
			}
			return driveReply(200, `{"files":[]}`)
		},
	}
	targets := map[string]PoolLocationTarget{"pool": {Member: "p1", Owner: "p1"}}
	ctx, c := poolMock(t, replies)
	rows, partial := c.PoolLocations(ctx, targets)
	if partial || len(rows) != 1 || rows[0].Path != "Name pool" || rows[0].Shortcut {
		t.Fatalf("owner %#v %t", rows, partial)
	}
	replies["/files"] = poolJSON{"files": []poolJSON{link("alias", "pool"), link("same-name", "other"), link("alias", "pool")}}
	rows, partial = c.PoolLocations(ctx, targets)
	if partial || len(rows) != 2 || !rows[1].Shortcut || rows[1].ID != "alias" || rows[1].Path != "Projects/Campaign assets" {
		t.Fatalf("targets %#v %t", rows, partial)
	}
	replies["/about"] = poolJSON{"user": poolJSON{"permissionId": "p2"}}
	if rows, partial = c.PoolLocations(ctx, targets); !partial || len(rows) != 0 {
		t.Fatal("returned locations after identity change")
	}
	targets["pool"] = PoolLocationTarget{Member: "p2", Owner: "p1"}
	replies["/files/pool"] = poolFixture("pool", poolJSON{"ownedByMe": false})
	if rows, partial = c.PoolLocations(ctx, targets); partial || len(rows) != 1 || !rows[0].Shortcut {
		t.Fatal("member shortcut missing")
	}
	targets["pool"] = PoolLocationTarget{Member: "p2", Owner: "changed"}
	if rows, partial = c.PoolLocations(ctx, targets); !partial || len(rows) != 0 {
		t.Fatal("returned locations for a different owner")
	}
	targets["pool"] = PoolLocationTarget{Member: "p2", Owner: "p1"}
	replies["/files/top"] = 403
	if rows, partial = c.PoolLocations(ctx, targets); !partial || len(rows) != 0 {
		t.Fatal("unverified path shown")
	}
}
