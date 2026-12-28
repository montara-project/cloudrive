package handlers

import (
	"context"
	"errors"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

// A source with an active Cloudrive link must stay. Expired and revoked links,
// and links of another account, do not count.
func TestMoverKeepsLinkedFiles(t *testing.T) {
	f := setupPools(t)
	account := f.account(f.ws, "mover-a", known(1, 1))
	other := f.account(f.ws, "mover-b", known(1, 1))
	now := time.Now().UTC()
	link := func(account uuid.UUID, file string, expires time.Time, revoked any) {
		t.Helper()
		token := append(uuid.New().NodeID(), make([]byte, 26)...)
		id := uuid.New()
		copy(token[6:], id[:])
		if _, err := f.db.ExecContext(t.Context(), `INSERT INTO public_links(id,workspace_id,account_id,file_id,file_name,token_hash,created_at,expires_at,revoked_at) VALUES($1,$2,$3,$4,'x',$5,$6,$7,$8)`,
			id, f.ws, account, file, token, now.Add(-2*time.Hour), expires, revoked); err != nil {
			t.Fatal(err)
		}
	}
	link(account, "active", now.Add(time.Hour), nil)
	link(account, "expired", now.Add(-time.Hour), nil)
	link(account, "revoked", now.Add(time.Hour), now)
	link(other, "elsewhere", now.Add(time.Hour), nil)

	e := moverEngine{f.app}
	nodes := []connectors.MoverNode{}
	for _, id := range []string{"active", "expired", "revoked", "elsewhere"} {
		nodes = append(nodes, connectors.MoverNode{Ref: connectors.MoverRef{ID: id}})
	}
	if err := e.linked(t.Context(), account, nodes); err != nil {
		t.Fatal(err)
	}
	for i, n := range nodes {
		if (n.MoveBlocked == "linked") != (i == 0) {
			t.Fatal(n)
		}
	}
	file := transferFile{Key: uuid.New(), Name: "x", Move: true, Node: transferNode{Ref: transferRef{ID: "active"}}, Authorize: func(context.Context) error { return nil }}
	file.Source.Account.ID = account
	_, copied := e.CopyFile(t.Context(), file)
	for _, err := range []error{copied, e.CheckMove(t.Context(), file), e.TrashSource(t.Context(), file, transferNode{})} {
		if !errors.Is(err, connectors.ErrMoverShared) {
			t.Fatal(err)
		}
	}
	file.Move = false // a plain copy keeps the source, so the link is fine
	if _, err := e.CopyFile(t.Context(), file); !errors.Is(err, connectors.ErrNotSupported) {
		t.Fatal(err)
	}
}
