package connectors

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

var _ PoolFindSource = (*gdriveConnector)(nil)

func TestPoolFind(t *testing.T) {
	list := poolJSON{}
	replies := map[string]any{"/files/pool": poolFixture("pool", nil), "/files": func(r *http.Request) (*http.Response, error) {
		q := r.URL.Query().Get("q")
		if !strings.Contains(q, `name = 'it\'s' and 'pool' in parents`) || !strings.HasSuffix(q, "trashed = false") {
			t.Error(q)
		}
		raw, err := json.Marshal(list)
		if err != nil {
			t.Error(err)
		}
		return driveReply(200, string(raw))
	}}
	ctx, c := poolMock(t, replies)
	in := func(id, name string) poolJSON {
		return poolFixture(id, poolJSON{"name": name, "parents": []string{"pool"}})
	}
	list["files"] = []poolJSON{in("one", "it's"), in("two", "IT'S")}
	if got, err := c.PoolFind(ctx, "pool", "it's"); err != nil || len(got) != 1 || got[0].ID != "one" {
		t.Fatalf("%+v %v", got, err)
	}
	// Any doubt about completeness is an error, never "not there".
	for _, bad := range []poolJSON{
		{"files": []poolJSON{}, "incompleteSearch": true},
		{"files": []poolJSON{}, "nextPageToken": "more"},
		{"files": []poolJSON{poolFixture("one", poolJSON{"name": "it's", "parents": []string{"elsewhere"}})}},
	} {
		list = bad
		if _, err := c.PoolFind(ctx, "pool", "it's"); err != ErrPoolUnavailable {
			t.Fatal(bad, err)
		}
	}
	replies["/files/pool"] = poolFixture("pool", poolJSON{"capabilities": poolJSON{}})
	if _, err := c.PoolFind(ctx, "pool", "it's"); err != ErrDenied {
		t.Fatal(err)
	}
	delete(replies, "/files/pool")
	if _, err := c.PoolFind(ctx, "pool", "it's"); err != ErrMissing {
		t.Fatal(err)
	}
}
