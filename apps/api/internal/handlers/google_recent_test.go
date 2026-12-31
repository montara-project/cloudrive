package handlers

import (
	"context"
	"testing"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"github.com/google/uuid"
)

type recentGoogleItems []connectors.MetadataItem

func (s recentGoogleItems) Metadata(context.Context, string, string, string) (connectors.MetadataPage, error) {
	return connectors.MetadataPage{Items: s}, nil
}

func sharedRecentItem(id, prefix string, owned bool, ancestors ...string) connectors.MetadataItem {
	return connectors.MetadataItem{
		Object: connectors.Object{ID: id, Key: prefix + id, LastModified: time.Unix(50, 0)},
		Name:   id, Prefix: prefix, Unlinked: prefix == "", OwnedByMe: owned, Ancestors: ancestors,
	}
}

func recentFrom(t *testing.T, id uuid.UUID, items ...connectors.MetadataItem) []RecentFile {
	t.Helper()
	l, err := googleRecent(t.Context(), models.StorageAccount{ID: id, DisplayName: id.String()}, recentGoogleItems(items), dtos.ListQuery{Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	return l.files
}

func TestRecentGoogleDedupe(t *testing.T) {
	folderOwner, uploader, viewer := uuid.New(), uuid.New(), uuid.New()
	views := [][]RecentFile{
		recentFrom(t, viewer, sharedRecentItem("photo", "", false), sharedRecentItem("orphan", "", false)),
		recentFrom(t, uploader, sharedRecentItem("photo", "", true, "pool")),
		recentFrom(t, folderOwner, sharedRecentItem("photo", "Shared/", false, "pool"), sharedRecentItem("mine", "Shared/", true)),
	}
	bucket := RecentFile{Bucket: "s3", Key: "photo", StorageAccountID: "s3", LastModified: time.Unix(60, 0)}
	other := bucket
	other.Bucket = "copy"
	// Accounts answer in any order.
	for _, order := range [][]int{{0, 1, 2}, {2, 1, 0}, {1, 2, 0}} {
		var google []RecentFile
		for _, i := range order {
			google = append(google, views[i]...)
		}
		r := recentListing{files: []RecentFile{bucket, other}, total: 2}
		r.addGoogle(google, dtos.ListQuery{Limit: 10})
		if r.total != 5 || len(r.files) != 5 || r.files[0].Bucket != "copy" || r.files[1].Bucket != "s3" || r.files[1].UploaderAccountID != "" {
			t.Fatal(order, r)
		}
		got := map[string]RecentFile{}
		for _, f := range r.files[2:] {
			got[f.ID] = f
		}
		photo := got["photo"]
		if photo.StorageAccountID != folderOwner.String() || photo.Key != "Shared/photo" || photo.ReadOnly || photo.Unlinked ||
			photo.UploaderAccountID != uploader.String() || photo.UploaderName != uploader.String() {
			t.Fatal(order, photo)
		}
		if got["mine"].UploaderAccountID != folderOwner.String() || got["orphan"].UploaderAccountID != "" {
			t.Fatal(order, got)
		}
	}
	// The page is cut after the merge, so copies never push other files out.
	r := recentListing{}
	r.addGoogle(append(append(append([]RecentFile{}, views[0]...), views[1]...), views[2]...), dtos.ListQuery{Limit: 2, Offset: 1})
	if files, meta := r.page(dtos.ListQuery{Limit: 2, Offset: 1}); len(files) != 2 || meta["total"] != 3 {
		t.Fatal(files, meta)
	}
}

func TestRecentGoogleTagsPostgres(t *testing.T) {
	f := setupPools(t)
	pool := f.create(f.owner, f.editor)
	upload := func(file, state string, account uuid.UUID) {
		f.exec(`INSERT INTO storage_pool_uploads(pool_id,user_id,idempotency_key,request_hash,folder_id,name,size,mime_type,state,file_id,account_id)
 VALUES($1,$2,$3,'x','root1','n',1,'text/plain',$4,$5,$6)`, pool.ID, f.uid, uuid.New(), state, file, account)
	}
	transfer := func(file, state string, from, to uuid.UUID) {
		f.exec(`INSERT INTO balance_ownerships(workspace_id,file_id,name,size_bytes,source_account_id,source_identity,destination_account_id,destination_identity,direct,previous_role,state)
 VALUES($1,$2,'n',1,$3,'s',$4,'d',true,'writer',$5)`, f.ws, file, from, to, state)
	}
	upload("tracked", "completed", f.editor)
	transfer("tracked", "completed", f.solo, f.owner)
	upload("failed", "failed", f.editor)
	transfer("moved", "completed", f.editor, f.owner)
	transfer("moved", "completed", f.owner, f.solo)
	transfer("offered", "canceled", f.editor, f.owner)

	var files []RecentFile
	for _, id := range []string{"tracked", "failed", "moved", "offered"} {
		files = append(files, recentFrom(t, f.owner, sharedRecentItem(id, "Shared/", true, "sub", pool.FolderID))...)
	}
	files = append(files, recentFrom(t, f.owner, sharedRecentItem("outside", "Other/", true, "outside"))...)
	files = append(files, RecentFile{Bucket: "s3", Key: "tracked", StorageAccountID: "s3"})
	if err := tagRecentUploaders(t.Context(), f.db, f.ws, files); err != nil {
		t.Fatal(err)
	}
	if err := tagRecentPools(t.Context(), f.db, f.ws, files); err != nil {
		t.Fatal(err)
	}
	for i, want := range []uuid.UUID{f.editor, f.owner, f.editor, f.owner} {
		got := files[i]
		if got.UploaderAccountID != want.String() || got.UploaderName == "" || got.StorageAccountID != f.owner.String() ||
			len(got.Pools) != 1 || got.Pools[0].ID != pool.ID || got.Pools[0].Name != pool.Name {
			t.Fatal(i, got)
		}
	}
	if files[4].Pools != nil || files[5].Pools != nil || files[5].UploaderAccountID != "" {
		t.Fatal(files[4:])
	}
	// Another workspace learns nothing about these files.
	foreign := recentFrom(t, f.solo, sharedRecentItem("tracked", "", false, pool.FolderID))
	if err := tagRecentUploaders(t.Context(), f.db, uuid.New(), foreign); err != nil {
		t.Fatal(err)
	}
	if err := tagRecentPools(t.Context(), f.db, uuid.New(), foreign); err != nil {
		t.Fatal(err)
	}
	if foreign[0].UploaderAccountID != "" || foreign[0].Pools != nil {
		t.Fatal(foreign)
	}
}
