package handlers

import (
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"context"
	"github.com/google/uuid"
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
	return connectors.MetadataPage{Items: []connectors.MetadataItem{{Object: connectors.Object{ID: "id", Key: "dir/file", LastModified: time.Unix(99, 0)}}}, Next: "next"}, nil
}

func TestRecentGooglePartial(t *testing.T) {
	q := dtos.ListQuery{Limit: 2}
	listing, err := googleRecent(t.Context(), models.StorageAccount{DisplayName: "source"}, recentGoogleStub{}, q)
	if err != nil || listing.partial != 1 || listing.total != 1 {
		t.Fatal(listing, err)
	}
	listing.files = append(listing.files, RecentFile{Bucket: "s3", LastModified: time.Unix(100, 0)})
	listing.keepNewest(q)
	if listing.files[0].Bucket != "s3" || listing.files[1].AccountName != "source" || listing.files[1].Key != "dir/file" {
		t.Fatal(listing)
	}
}
