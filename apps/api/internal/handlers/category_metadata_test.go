package handlers

import (
	"errors"
	"io/fs"
	"os"
	"strconv"
	"testing"

	"cloudrive/api/internal/lib"
	"cloudrive/api/migrations"
	"github.com/google/uuid"
)

func (f *poolCategoryFixture) text(q string, args ...any) (s string) {
	f.t.Helper()
	if err := f.db.QueryRow(q, args...).Scan(&s); err != nil {
		f.t.Fatal(q, err)
	}
	return
}

// Row versions of everything a publish may touch. xmax also reveals locks.
func (f *poolCategoryFixture) versions() string {
	f.t.Helper()
	return f.text(`SELECT (SELECT string_agg(concat(id,xmin,xmax),',' ORDER BY id) FROM category_paths)
 ||(SELECT string_agg(concat(object_id,account_id,xmin),',' ORDER BY object_id,account_id) FROM category_access)`)
}

func TestCategoryEntries(t *testing.T) {
	f := setupPoolCategories(t)
	pairs := func() int64 { return f.number("SELECT count(*) FROM category_paths WHERE workspace_id=$1", f.ws) }
	entry := func(account uuid.UUID, id, field string) string {
		t.Helper()
		return f.text("SELECT coalesce(entry->>$3,'') FROM category_files WHERE account_id=$1 AND object_key=$2", account, categoryObjectKey(id), field)
	}
	gen := uuid.New()
	files := []DriveEntry{dedupeFile("a", "a.pdf", "root1"), dedupeFile("b", "b.pdf", "root1"), dedupeFile("c", "c.pdf", "root1")}
	for _, id := range []uuid.UUID{f.owner, f.editor} {
		f.mustPublish(id, categoryBatch{Generation: gen, Complete: true, Files: files})
	}
	if pairs() != 1 {
		t.Fatal("equal private metadata was not shared", pairs())
	}
	before := f.versions()
	f.mustPublish(f.owner, categoryBatch{Generation: gen, Files: files})
	if f.versions() != before {
		t.Fatal("unchanged files were rewritten")
	}

	// Same chain, other flags: only this account and this file change.
	starred := files[0]
	starred.Starred = true
	f.mustPublish(f.owner, categoryBatch{Delta: true, Files: []DriveEntry{starred}})
	if entry(f.owner, "a", "starred") != "true" || entry(f.owner, "b", "starred") != "" || entry(f.editor, "a", "starred") != "" || pairs() != 2 {
		t.Fatal("a flag leaked to another file or account", pairs())
	}
	f.collect()
	f.consistent()
	f.mustPublish(f.owner, categoryBatch{Delta: true, Files: files[:1]})
	f.collect()
	if entry(f.owner, "a", "starred") != "" || pairs() != 1 {
		t.Fatal("unused metadata survived", pairs())
	}

	// A source change on the same mapping moves the counters and the filters.
	mine := files[1]
	mine.Source, mine.Prefix = "my_drive", "Folder/"
	f.mustPublish(f.owner, categoryBatch{Delta: true, Files: []DriveEntry{mine}})
	sources := func() string {
		return f.text("SELECT string_agg(source||files,',' ORDER BY source) FROM category_source_counts WHERE account_id=$1 AND files>0", f.owner)
	}
	if got := sources(); got != "my_drive1,shared_with_me2" {
		t.Fatal(got)
	}
	only := "&accounts=" + f.owner.String()
	for query, want := range map[string]string{
		"": "a,b,c", "&source=my_drive": "b", "&source=shared_with_me": "a,c", "&source=unlinked": "", "&source=my_drive&q=c": "",
	} {
		if got := f.list(f.ws, "?category=pdf"+only+query, 200).ids(); got != want {
			t.Fatalf("%q: got %q want %q", query, got, want)
		}
	}
	// The own copy wins the duplicate and shows its own metadata.
	for _, e := range f.list(f.ws, "?category=pdf", 200).Data {
		if e.ID == "b" && (e.AccountID != f.owner.String() || e.Source != "my_drive" || e.Prefix != "Folder/" || e.ParentID != "p") {
			t.Fatalf("%+v", e)
		}
	}
	f.mustPublish(f.owner, categoryBatch{Delta: true, Removed: []string{"b"}})
	if got := sources(); got != "shared_with_me2" {
		t.Fatal(got)
	}

	// Files listed by the user stream before their drive became a member.
	member := files[2]
	member.DriveID = "teamdrive"
	f.mustPublish(f.owner, categoryBatch{Delta: true, Files: []DriveEntry{member}})
	tx, err := f.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if err = errors.Join(retireDrives(t.Context(), tx, f.owner, []string{"teamdrive"}), tx.Commit()); err != nil {
		t.Fatal(err)
	}
	if got := f.list(f.ws, "?category=pdf"+only, 200).ids(); got != "a" {
		t.Fatal(got)
	}
	f.collect()
	f.consistent()
	if n := f.number("SELECT count(*) FROM category_access x JOIN category_paths p ON p.id=x.path_id WHERE x.source<>coalesce(p.entry->>'source','my_drive')"); n != 0 {
		t.Fatal("source differs from the metadata", n)
	}
}

func TestCategoryEntriesMigration(t *testing.T) {
	f := setupPoolCategories(t)
	odd := dedupeFile("odd", "odd.pdf", `a,"b`, `\ é`)
	odd.Prefix = `Ünï "q" \ 'x'/`
	odd.Source = "my_drive"
	loose, starred := dedupeFile("loose", "loose.pdf"), dedupeFile("x", "x.pdf", "root1")
	starred.Starred = true
	files := []DriveEntry{odd, loose, starred, dedupeFile("y", "y.pdf", "root1")}
	gen := uuid.New()
	f.mustPublish(f.owner, categoryBatch{Generation: gen, Files: files})
	f.mustPublish(f.editor, categoryBatch{Generation: gen, Files: files[1:]})
	f.exec("INSERT INTO category_files(account_id,object_key,generation,category,search_name,entry) VALUES($1,'seed',$2,'pdf','seed','{}')", f.editor, gen)
	// A pair still queued for collection must not survive as a chain.
	f.mustPublish(f.owner, categoryBatch{Delta: true, Generation: gen, Files: []DriveEntry{dedupeFile("gone", "gone.pdf", "gone")}})
	f.mustPublish(f.owner, categoryBatch{Delta: true, Generation: gen, Removed: []string{"gone"}})
	snapshot := func() string {
		t.Helper()
		return f.text(`SELECT (SELECT jsonb_agg(to_jsonb(c) ORDER BY account_id,object_key) FROM category_files c)::text
 ||(SELECT jsonb_agg(to_jsonb(c) ORDER BY account_id) FROM category_scans c)::text
 ||(SELECT jsonb_agg(to_jsonb(c) ORDER BY account_id,source,scan_drive) FROM category_source_counts c)::text`)
	}
	before := snapshot()
	db, err := lib.OpenDB(os.Getenv("TEST_EDIT_DSN"))
	if err != nil {
		t.Fatal(err)
	}
	m, err := lib.NewMigrator(db)
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	names, err := fs.Glob(migrations.FS, "*.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	latest, err := strconv.Atoi(names[len(names)-1][:6])
	if err != nil {
		t.Fatal(err)
	}
	// Some harnesses apply the schema by psql, without a version row.
	if err = m.Force(latest); err != nil {
		t.Fatal(err)
	}
	for i, step := range []func() error{func() error { return m.Migrate(36) }, m.Up, func() error { return m.Migrate(36) }, m.Up} {
		if err = step(); err != nil {
			t.Fatal(i, err)
		}
		if got := snapshot(); got != before {
			t.Fatalf("step %d changed data\n%s\n%s", i, before, got)
		}
	}
	if n := f.number("SELECT count(*) FROM category_paths p WHERE NOT EXISTS(SELECT FROM category_access WHERE path_id=p.id)"); n != 0 {
		t.Fatal("unmapped rows after migrating", n)
	}
	f.collect()
	f.consistent()
	// Migrated digests equal the ones a publisher computes.
	versions := f.versions()
	f.mustPublish(f.owner, categoryBatch{Generation: gen, Files: files})
	if f.versions() != versions {
		t.Fatal("migrated rows were rewritten")
	}
	f.mustPublish(f.editor, categoryBatch{Delta: true, Removed: []string{"x", "loose"}})
	f.collect()
	f.consistent()
}
