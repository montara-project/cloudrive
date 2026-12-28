package handlers

import (
	"cloudrive/api/internal/app"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"
	"context"
	"database/sql"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"net/http/httptest"
	"testing"
	"time"
)

func TestGoogleAvailable(t *testing.T) {
	ws := uuid.New()
	a := models.StorageAccount{WorkspaceID: ws, Status: "active"}
	p := models.Provider{Slug: "google_drive", IsActive: true}
	if !googleAvailable(ws, a, p) || googleAvailable(uuid.New(), a, p) {
		t.Fatal("workspace scope")
	}
	a.Status = "revoked"
	if googleAvailable(ws, a, p) {
		t.Fatal("disconnected account")
	}
}

type recentGoogleStub struct{}

func (recentGoogleStub) Metadata(ctx context.Context, view, term, token string) (connectors.MetadataPage, error) {
	if view != "recent" || term != "" || token != "" {
		return connectors.MetadataPage{}, connectors.ErrDenied
	}
	return connectors.MetadataPage{Items: []connectors.MetadataItem{{Object: connectors.Object{ID: "id", Starred: true, Key: "dir/file", ContentType: "application/vnd.google-apps.shortcut", ShortcutMime: "application/vnd.google-apps.folder", LastModified: time.Unix(99, 0)}}}, Next: "next"}, nil
}

func TestRecentGooglePartial(t *testing.T) {
	q := dtos.ListQuery{Limit: 2}
	listing, err := googleRecent(t.Context(), models.StorageAccount{DisplayName: "source"}, recentGoogleStub{}, q)
	if err != nil || listing.partial != 1 || listing.total != 1 {
		t.Fatal(listing, err)
	}
	if item := listing.files[0]; !item.Shortcut || !item.ReadOnly || item.Type != "folder" {
		t.Fatal("recent alias must be a read-only folder", item)
	}
	listing.files = append(listing.files, RecentFile{Bucket: "s3", LastModified: time.Unix(100, 0)})
	listing.keepNewest(q)
	if !listing.files[1].Starred || listing.files[1].ID != "id" || listing.files[0].Bucket != "s3" || listing.files[1].AccountName != "source" || listing.files[1].Key != "dir/file" {
		t.Fatal(listing)
	}
}

func TestGoogleStarMemberForbidden(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	uid, org, ws := uuid.New(), uuid.New(), uuid.New()
	_, err = db.Exec(`CREATE TABLE workspaces(id TEXT,organization_id TEXT,name TEXT,slug TEXT,description TEXT,created_by TEXT,deleted_at TIMESTAMP,created_at TIMESTAMP,updated_at TIMESTAMP);
 CREATE TABLE organization_members(id TEXT,organization_id TEXT,user_id TEXT,role TEXT,created_at TIMESTAMP,updated_at TIMESTAMP);`)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("INSERT INTO workspaces VALUES(?,?,'test','test',NULL,?,NULL,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", ws, org, uid); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("INSERT INTO organization_members VALUES(?,?,?,'member',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", uuid.New(), org, uid); err != nil {
		t.Fatal(err)
	}
	application := &app.Application{DB: db}
	application.Repositories = repositories.New(application.Config.App, db, nil)
	h := s3GatewayHandler{app: application}

	api := fiber.New(fiber.Config{ErrorHandler: func(c fiber.Ctx, err error) error { status, _ := apperr.From(err); return c.SendStatus(status) }})
	api.Use(func(c fiber.Ctx) error { lib.ContextSetUID(c, uid); return c.Next() })
	api.Patch("/:wsId", h.DriveStar)
	res, err := api.Test(httptest.NewRequest("PATCH", "/"+ws.String(), nil))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != 403 {
		t.Fatal(res.StatusCode)
	}
}

func TestGoogleFolderAndFileStars(t *testing.T) {
	page := connectors.ListPage{CommonPrefixes: []string{"a/folder/"}, FolderObjects: []connectors.Object{{ID: "folder", Starred: true}}, Objects: []connectors.Object{{ID: "file", Starred: true, Key: "a/file"}}}
	entries := drivePageEntries(page, models.StorageAccount{}, models.Provider{Slug: "google_drive"}, "a/")
	if len(entries) != 2 || entries[0].ID != "folder" || entries[1].ID != "file" || !entries[0].Starred || !entries[1].Starred {
		t.Fatal(entries)
	}
}

type manyFiles struct{}

func (manyFiles) Metadata(_ context.Context, _, _, token string) (connectors.MetadataPage, error) {
	return connectors.MetadataPage{Items: make([]connectors.MetadataItem, 100), Next: token + "n"}, nil
}
func TestRecentLookaheadComplete(t *testing.T) {
	r, err := googleRecent(t.Context(), models.StorageAccount{}, manyFiles{}, dtos.ListQuery{Limit: 100})
	if err != nil || r.partial != 0 || r.total != 200 {
		t.Fatal(err, r.partial, r.total)
	}
	status, _ := apperr.From(driveError(connectors.ErrGoogleQuota))
	if status != 429 {
		t.Fatal(status)
	}
}

func TestGoogleShortcutClassification(t *testing.T) {
	obj := connectors.Object{ID: "alias", Key: "Team's folder", ContentType: "application/vnd.google-apps.shortcut", ShortcutMime: "application/vnd.google-apps.folder", ShortcutTarget: "target"}
	account := models.StorageAccount{}
	page := connectors.ListPage{Objects: []connectors.Object{obj}}
	root := drivePageEntries(page, account, models.Provider{Slug: "google_drive"}, "")
	search := metadataEntries(connectors.MetadataPage{Items: []connectors.MetadataItem{{Object: obj, Name: obj.Key}}}, account)
	for _, items := range [][]DriveEntry{root, search} {
		if len(items) != 1 || items[0].ID != "alias" || items[0].ShortcutTargetID != "target" || items[0].Name != obj.Key || items[0].Type != "folder" || !items[0].Shortcut || !items[0].ReadOnly {
			t.Fatal(items)
		}
	}
	if other := drivePageEntries(page, account, models.Provider{Slug: "other"}, ""); other[0].ReadOnly || other[0].ShortcutTargetID != "" || other[0].Type != "file" {
		t.Fatal(other)
	}
}
