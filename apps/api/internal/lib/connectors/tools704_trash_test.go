package connectors

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

func TestTools704TrashedRevisions(t *testing.T) {
	ctx, c := client704(t, func(r *http.Request) (*http.Response, error) {
		switch r.URL.Path {
		case "/drive/v3/files/scope":
			return driveReply(200, fixtureRoot704)
		case "/drive/v3/files/file":
			return driveReply(200, strings.Replace(fixtureFile704, `"trashed":false`, `"trashed":true`, 1))
		case "/drive/v3/files/file/revisions":
			return driveReply(200, `{"revisions":[{"id":"1","modifiedTime":"2026-01-01T00:00:00Z","size":"5","mimeType":"text/plain"}]}`)
		}
		t.Fatal(r.URL)
		return nil, nil
	})
	run := func(op string, trashed bool) (string, error) {
		out, err := c.Tools704(ctx, []byte(settings704), op, Tools704Request{ID: "file", Trashed: trashed})
		b, _ := json.Marshal(out)
		return string(b), err
	}
	if out, err := run("item", true); err != nil || !strings.Contains(out, `"canModifyContent":false`) || !strings.Contains(out, `"copyAllowed":false`) {
		t.Fatal(out, err)
	}
	if out, err := run("revisions", true); err != nil || !strings.Contains(out, `"id":"1"`) {
		t.Fatal(out, err)
	}
	for _, op := range []string{"item", "revisions", "export", "activity", "restore"} {
		if _, err := run(op, op != "item" && op != "revisions"); err == nil {
			t.Errorf("%s read a trashed file", op)
		}
	}
}
