package handlers

import (
	"slices"
	"testing"
)

// Retain the ordered index even when few files match. Rare types
// must still page in key order without reading every file.
func TestCategoryKindIndex(t *testing.T) {
	f := setupPoolCategories(t)
	f.db.SetMaxOpenConns(1) // statistics are flushed per connection
	f.exec(`INSERT INTO category_scans(account_id,revision,generation,indexed,failure,partial) VALUES($1,1,gen_random_uuid(),true,'',false)`, f.owner)
	// One statement: the view's trigger inserts row by row and takes 20 s here.
	f.exec(`WITH o AS (INSERT INTO category_objects(workspace_id,object_key,category,search_name,entry,digest)
 SELECT $2::uuid,encode(sha256(convert_to('k'||i,'UTF8')),'hex'),CASE WHEN i%100=0 THEN 'presentation' ELSE 'image' END,'f'||i,
 jsonb_build_object('id','k'||i,'name','f'||i,'type','file','size',1,'last_modified','2026-01-01T00:00:00Z'),sha256(convert_to($2::uuid::text||i,'UTF8'))
 FROM generate_series(1,15000) i RETURNING id),
 p AS (INSERT INTO category_paths(workspace_id,ancestors,entry,digest)
 VALUES($2,'{}','{}',category_path_digest($2,'{}','{}')) RETURNING id)
 INSERT INTO category_access(object_id,account_id,generation,path_id,source)
 SELECT o.id,$1,gen_random_uuid(),p.id,'my_drive' FROM o CROSS JOIN p`, f.owner, f.ws)
	f.exec("ANALYZE category_objects, category_access")
	scans := func() int64 {
		f.exec("SELECT pg_stat_force_next_flush()")
		return f.number("SELECT idx_scan FROM pg_stat_user_indexes WHERE indexrelname='category_object_page'")
	}
	before := scans()
	first := f.list(f.ws, "?category=presentation", 200)
	second := f.list(f.ws, "?category=presentation&cursor="+first.Metadata.Next, 200)
	if len(first.Data) != 100 || len(second.Data) != 50 || second.Metadata.Next != "" {
		t.Fatal(len(first.Data), len(second.Data), second.Metadata.Next)
	}
	keys := []string{}
	for _, e := range append(first.Data, second.Data...) {
		keys = append(keys, categoryObjectKey(e.ID))
	}
	if !slices.IsSorted(keys) || len(slices.Compact(keys)) != 150 {
		t.Fatal("pages are out of order or repeat files")
	}
	if scans() == before {
		t.Fatal("a rare type did not use category_object_page")
	}
}
