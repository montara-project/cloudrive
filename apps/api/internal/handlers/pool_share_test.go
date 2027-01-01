package handlers

import (
	"context"
	"fmt"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type shareSource struct {
	poolDriveSource
	shareErr error
}

func (s shareSource) BalanceAccount(context.Context) (connectors.PoolIdentity, connectors.PoolQuota, error) {
	u := s.d.users[s.id]
	return connectors.PoolIdentity{PermissionID: u.id, Email: u.id + "@example.invalid"}, u.q, u.err
}

func (s shareSource) PoolShare(_ context.Context, folder string, to connectors.PoolIdentity) (string, error) {
	if s.shareErr != nil {
		return "", s.shareErr
	}
	s.d.mu.Lock()
	defer s.d.mu.Unlock()
	f := s.d.files[folder]
	if s.d.users[s.id].id != f.owner || to.Email != to.PermissionID+"@example.invalid" {
		return "", connectors.ErrDenied
	}
	f.access[to.PermissionID] = "writer"
	return to.PermissionID, nil
}

func TestPoolSharePostgres(t *testing.T) {
	f := setupPools(t)
	p := f.create()
	path := "/" + p.ID.String() + "/members/share"
	var failure error
	f.h.source = func(_ context.Context, a accountWithProvider) (connectors.GooglePoolSource, error) {
		return shareSource{poolDriveSource{f.drive, a.ID}, failure}, nil
	}
	share := func(account uuid.UUID, status int) {
		t.Helper()
		var result *poolView
		if status == 200 {
			result = &p
		}
		f.call("POST", path, fiber.Map{"account_id": account}, status, result)
	}
	share(f.account(f.other, "foreign", known(1, 1)), 404)
	share(f.owner, 409)
	share(f.solo, 422)
	f.exec("UPDATE storage_accounts SET account_email=display_name||'@example.invalid' WHERE workspace_id=$1", f.ws)
	f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
	share(f.solo, 403)
	f.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1", f.org)
	failure = connectors.ErrPoolShareScope
	share(f.solo, 422)
	failure = connectors.ErrDenied
	share(f.solo, 422)
	failure = connectors.ErrPoolUnavailable
	share(f.solo, 502)
	failure = nil
	f.exec("UPDATE storage_accounts SET account_email='other@example.invalid' WHERE id=$1", f.solo)
	share(f.solo, 409)
	f.exec("UPDATE storage_accounts SET account_email='solo@example.invalid' WHERE id=$1", f.solo)
	f.drive.users[f.solo].err = connectors.ErrGoogleQuota
	share(f.solo, 502)
	f.drive.users[f.solo].err = nil
	if f.drive.files["root1"].access["solo"] != "" {
		t.Fatal("shared before verification")
	}
	verifyCount := func(want int) {
		t.Helper()
		var members, events int
		err := f.db.QueryRow("SELECT (SELECT count(*) FROM storage_pool_members WHERE pool_id=$1), (SELECT count(*) FROM storage_pool_history WHERE pool_id=$1 AND action='member_added')", p.ID).Scan(&members, &events)
		if err != nil || members != want || events != want {
			t.Fatalf("members %d, events %d, want %d: %v", members, events, want, err)
		}
	}
	verifyCount(1)
	f.drive.hook = func(id uuid.UUID, _ string) {
		if id == f.solo {
			f.drive.users[id].err = connectors.ErrDenied
		}
	}
	share(f.solo, 502)
	verifyCount(1)
	f.drive.hook = nil
	f.drive.users[f.solo].err = nil
	share(f.solo, 200)
	if len(p.Members) != 2 || *p.Capacity.Total != 150 {
		t.Fatalf("unexpected pool %+v", p)
	}
	share(f.solo, 409)
	share(f.editor, 200)
	share(f.alias, 409)
	verifyCount(3)
}

func TestPoolShareLimitPostgres(t *testing.T) {
	f := setupPools(t)
	var members []uuid.UUID
	for i := 1; i < poolMaxMembers; i++ {
		name := fmt.Sprintf("user%d", i)
		members = append(members, f.account(f.ws, name, known(1, 1)))
		f.drive.files["root1"].access[name] = "writer"
	}
	p := f.create(members...)
	f.call("POST", "/"+p.ID.String()+"/members/share", fiber.Map{"account_id": f.solo}, 409, nil)
}
