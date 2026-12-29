package handlers

import (
	"context"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

func TestPoolLocationTargets(t *testing.T) {
	owner, reader, removed := uuid.New(), uuid.New(), uuid.New()
	targets := locationTargets([]poolView{{FolderID: "folder", Members: []poolMember{
		{AccountID: reader, Role: "member", permissionID: "reader", Status: "read_only"},
		{AccountID: removed, Role: "member", permissionID: "old", Status: "disconnected"},
		{AccountID: owner, Role: "owner", permissionID: "owner", Status: "ok"},
	}}})
	if len(targets) != 2 || targets[reader]["folder"].Owner != "owner" || targets[reader]["folder"].Member != "reader" || targets[removed] != nil {
		t.Fatalf("%+v", targets)
	}
}

func (s poolDriveSource) PoolLocations(ctx context.Context, targets map[string]connectors.PoolLocationTarget) ([]connectors.PoolLocation, bool) {
	return []connectors.PoolLocation{
		{FolderID: "root1", ID: "alias", Shortcut: true, Path: "Projects/Campaign assets"},
		{FolderID: "unrelated", ID: "other", Shortcut: true, Path: "Projects/Campaign assets"},
	}, false
}

func TestPoolLocationsScope(t *testing.T) {
	f := setupPools(t)
	f.create(f.editor)
	var got poolLocations
	f.call("GET", "/locations", nil, 200, &got)
	if got.Partial || len(got.Locations) != 2 {
		t.Fatalf("locations: %+v", got)
	}
	for _, r := range got.Locations {
		if r.FolderID != "root1" || r.AccountID != f.owner && r.AccountID != f.editor {
			t.Fatalf("unexpected location: %+v", r)
		}
	}
	f.call("GET", "/locations?outsider", nil, 403, nil)
	f.callIn(f.other, "GET", "/locations", nil, 200, &got)
	if len(got.Locations) != 0 {
		t.Fatal("locations crossed workspace boundary")
	}
}
