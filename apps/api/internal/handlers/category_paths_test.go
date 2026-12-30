package handlers

import (
	"fmt"
	"testing"

	"github.com/google/uuid"
)

func TestCategoryPaths(t *testing.T) {
	f := setupPoolCategories(t)
	paths := func() int64 {
		return f.number("SELECT count(DISTINCT ancestors) FROM category_paths WHERE workspace_id=$1 AND ancestors<>'{}'", f.ws)
	}
	chain := func(account uuid.UUID, id string) (s string) {
		t.Helper()
		if err := f.db.QueryRow("SELECT array_to_string(ancestors,'>') FROM category_files WHERE account_id=$1 AND object_key=$2", account, categoryObjectKey(id)).Scan(&s); err != nil {
			t.Fatal(err)
		}
		return s
	}
	long := []string{}
	for i := range 200 { // over the btree key limit
		long = append(long, fmt.Sprintf("%033d", i))
	}
	files := []DriveEntry{
		dedupeFile("f1", "f1.pdf", "sub", "root1"), dedupeFile("f2", "f2.pdf", "sub", "root1"),
		dedupeFile("order", "order.pdf", "root1", "sub"), dedupeFile("odd", "odd.pdf", `a,"b`, `\ é`),
		dedupeFile("long", "long.pdf", long...), dedupeFile("loose", "loose.pdf"),
	}
	gen := uuid.New()
	for _, id := range []uuid.UUID{f.owner, f.editor} {
		f.mustPublish(id, categoryBatch{Generation: gen, Complete: true, Files: files})
	}
	if paths() != 4 {
		t.Fatal("equal chains were not shared, or different ones were", paths())
	}
	if chain(f.owner, "f1") != "sub>root1" || chain(f.owner, "order") != "root1>sub" || chain(f.owner, "odd") != `a,"b>\ é` ||
		len(chain(f.owner, "long")) != 200*34-1 || chain(f.owner, "loose") != "" {
		t.Fatal("chain changed")
	}
	// Equal chains in another workspace stay separate.
	other := f.account(f.other, "owner", known(1, 1))
	f.mustPublish(other, categoryBatch{Complete: true, Files: files[:1]})
	if n := f.number("SELECT count(*) FROM category_paths WHERE workspace_id=$1", f.other); n != 1 || paths() != 4 {
		t.Fatal(n, paths())
	}

	// xmax also reveals a row lock, which would be a write too.
	version := func() int64 {
		return f.number(`SELECT (SELECT sum(xmin::text::bigint+xmax::text::bigint) FROM category_paths)+(SELECT sum(xmin::text::bigint) FROM category_access)`)
	}
	before := version()
	f.mustPublish(f.owner, categoryBatch{Generation: gen, Files: files})
	if version() != before || f.number("SELECT count(*) FROM category_path_orphans") != 0 {
		t.Fatal("unchanged files were rewritten")
	}

	// Moving only the parent folder changes nothing but the chain.
	files[2].ancestors = []string{"elsewhere"}
	f.mustPublish(f.owner, categoryBatch{Delta: true, Files: files[2:3]})
	f.collect()
	if chain(f.owner, "order") != "elsewhere" || chain(f.editor, "order") != "root1>sub" || paths() != 5 {
		t.Fatal("a move leaked to another account", paths())
	}
	f.mustPublish(f.editor, categoryBatch{Delta: true, Removed: []string{"order"}})
	files[2].ancestors = nil
	f.mustPublish(f.owner, categoryBatch{Delta: true, Files: files[2:3]}) // its poll collects the editor's chain
	// A publisher holds the chain, so the collector must skip and retry it.
	tx, err := f.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if _, err = tx.Exec("SELECT FROM category_paths WHERE workspace_id=$1 FOR KEY SHARE", f.ws); err != nil {
		t.Fatal(err)
	}
	f.collect()
	if paths() != 4 || f.number("SELECT count(*) FROM category_path_orphans") == 0 {
		t.Fatal("locked chain collected or forgotten")
	}
	_ = tx.Rollback()
	f.collect()
	if chain(f.owner, "order") != "" || paths() != 3 {
		t.Fatal("orphan chain survived", paths())
	}
	f.consistent()
	f.exec("UPDATE storage_accounts SET deleted_at=now() WHERE workspace_id IN ($1,$2)", f.ws, f.other)
	f.collect()
	if f.number("SELECT count(*) FROM category_paths") != 0 {
		t.Fatal("soft delete retained chains")
	}
	f.consistent()
}
