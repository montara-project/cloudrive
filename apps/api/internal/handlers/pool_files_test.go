package handlers

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestPoolFilesUploadedPostgres(t *testing.T) {
	f := setupPools(t)
	pool := f.create(f.editor)
	other := uuid.New()
	f.exec("INSERT INTO storage_pools SELECT (jsonb_populate_record(p,jsonb_build_object('id',$2::uuid,'folder_id','other'))).* FROM storage_pools p WHERE id=$1", pool.ID, other)
	for _, id := range []string{"tie1", "tie2", "never"} {
		f.drive.files[id] = &poolDriveFile{parent: "root1", name: "same.txt", owner: "owner", size: 1}
	}
	base := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	upload := func(pool uuid.UUID, file, state string, hour int) {
		f.exec(`INSERT INTO storage_pool_uploads(pool_id,user_id,idempotency_key,request_hash,folder_id,name,size,mime_type,state,file_id,finished_at)
 VALUES($1,$2,$3,'x','root1','n',1,'text/plain',$4,$5,$6)`, pool, f.uid, uuid.New(), state, file, base.Add(time.Duration(hour)*time.Hour))
	}
	upload(pool.ID, "b", "completed", 1)
	upload(pool.ID, "b", "completed", 5) // the latest completed upload counts
	upload(pool.ID, "private", "completed", 3)
	upload(pool.ID, "tie1", "completed", 2)
	upload(pool.ID, "tie2", "completed", 2)
	upload(pool.ID, "a", "failed", 9)
	upload(other, "a", "completed", 9)

	var page struct {
		Data []struct {
			ID       string
			Uploaded *time.Time `json:"uploaded_at"`
		}
	}
	raw := f.call("GET", "/"+pool.ID.String()+"/files?sort=uploaded", nil, 200, nil)
	if err := json.Unmarshal([]byte(raw), &page); err != nil {
		t.Fatal(err)
	}
	want := map[string]int{"b": 5, "private": 3, "tie1": 2, "tie2": 2}
	for _, file := range page.Data {
		hour, ok := want[file.ID]
		if ok != (file.Uploaded != nil) || ok && !file.Uploaded.Equal(base.Add(time.Duration(hour)*time.Hour)) {
			t.Fatalf("%s uploaded at %v", file.ID, file.Uploaded)
		}
	}

	// A modified time newer than every upload must not outrank an upload.
	f.exec("UPDATE storage_pool_files SET modified_at=now() WHERE pool_id=$1 AND file_id='never'", pool.ID)
	const uploaded = "sub,b,private,tie1,tie2,never,a"
	paged := ""
	for _, offset := range []string{"1", "3", "5"} { // later pages reuse the scan
		paged += "," + f.files(pool.ID, "?sort=uploaded&limit=2&offset="+offset).ids()
	}
	if "sub"+paged != uploaded {
		t.Fatal("uploaded pages", paged)
	}
	if got := f.files(pool.ID, "?sort=modified&limit=2&offset=1").ids(); got != "never,a" {
		t.Fatal("modified", got)
	}
	const byName = "sub,a,b,private,never,tie1,tie2"
	for _, query := range []string{"", "?sort=name"} {
		if got := f.files(pool.ID, query).ids(); got != byName {
			t.Fatal("default order", query, got)
		}
	}
	f.call("GET", "/"+pool.ID.String()+"/files?sort=size", nil, 400, nil)
}
