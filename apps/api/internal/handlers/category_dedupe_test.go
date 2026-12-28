package handlers

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"slices"
	"strconv"
	"strings"
	"testing"

	"cloudrive/api/internal/lib"
	"cloudrive/api/migrations"
	"github.com/google/uuid"
)

func dedupeFile(id, name string, ancestors ...string) DriveEntry {
	return DriveEntry{ID: id, Name: name, Type: "file", Size: 7, Owner: "o@example.invalid", Source: "shared_with_me", ParentID: "p", ancestors: ancestors}
}

func (f *poolCategoryFixture) publish(id uuid.UUID, b categoryBatch) error {
	a := f.source(id)
	st, err := f.pg.Read(f.t.Context(), a)
	if err != nil {
		return err
	}
	if b.Generation == uuid.Nil {
		b.Generation = uuid.New()
	}
	return f.pg.Write(f.t.Context(), a, st, b)
}

func (f *poolCategoryFixture) mustPublish(id uuid.UUID, b categoryBatch) {
	f.t.Helper()
	if err := f.publish(id, b); err != nil {
		f.t.Fatal(err)
	}
}

func (f *poolCategoryFixture) number(q string, args ...any) (n int64) {
	f.t.Helper()
	if err := f.db.QueryRow(q, args...).Scan(&n); err != nil {
		f.t.Fatal(q, err)
	}
	return
}

func (f *poolCategoryFixture) objects() int64 {
	return f.number("SELECT count(*) FROM category_objects WHERE workspace_id=$1", f.ws)
}

func (f *poolCategoryFixture) collect() {
	f.t.Helper()
	f.exec("SELECT collect_category_objects(10000),collect_category_paths(10000)")
}

// Every mapping resolves once per account, no object lacks a mapping and the
// maintained counters equal the rows.
func (f *poolCategoryFixture) consistent() {
	f.t.Helper()
	for what, q := range map[string]string{
		"duplicate key":  `SELECT count(*) FROM (SELECT FROM category_files GROUP BY account_id,object_key HAVING count(*)>1) x`,
		"orphan object":  `SELECT count(*) FROM category_objects o WHERE NOT EXISTS(SELECT FROM category_access WHERE object_id=o.id)`,
		"queue":          `SELECT count(*) FROM category_orphans`,
		"orphan path":    `SELECT count(*) FROM category_paths p WHERE NOT EXISTS(SELECT FROM category_access WHERE path_id=p.id)`,
		"path queue":     `SELECT count(*) FROM category_path_orphans`,
		"foreign path":   `SELECT count(*) FROM category_access x JOIN category_paths p ON p.id=x.path_id JOIN storage_accounts a ON a.id=x.account_id WHERE a.workspace_id<>p.workspace_id`,
		"file counter":   `SELECT count(*) FROM category_scans s WHERE file_count<>(SELECT count(*) FROM category_files WHERE account_id=s.account_id)`,
		"source counter": `SELECT count(*) FROM category_source_counts c WHERE files<>(SELECT count(*) FROM category_files f WHERE f.account_id=c.account_id AND f.scan_drive=c.scan_drive AND COALESCE(entry->>'source','my_drive')=c.source)`,
	} {
		if n := f.number(q); n != 0 {
			f.t.Fatal(what, n)
		}
	}
}

func TestCategoryDedupeIsolation(t *testing.T) {
	f := setupPoolCategories(t)
	common, stale := dedupeFile("same", "plan.pdf", "root1"), dedupeFile("same", "secret-draft.pdf")
	stale.Owner, stale.Starred = "hidden@example.invalid", true
	f.mustPublish(f.owner, categoryBatch{Complete: true, Files: []DriveEntry{common, dedupeFile("mine", "mine.pdf")}})
	common.Source, common.Prefix, common.ParentID, common.ancestors = "my_drive", "Folder/", "other", nil
	f.mustPublish(f.editor, categoryBatch{Complete: true, Files: []DriveEntry{common}})
	if f.objects() != 2 {
		t.Fatal("equal metadata was not shared", f.objects())
	}
	f.mustPublish(f.solo, categoryBatch{Complete: true, Files: []DriveEntry{stale}})
	if f.objects() != 3 {
		t.Fatal("different metadata must not be shared", f.objects())
	}
	only := func(id uuid.UUID) categoryEntry {
		t.Helper()
		got := f.list(f.ws, "?category=pdf&q=p&accounts="+id.String(), 200)
		if id == f.solo {
			got = f.list(f.ws, "?category=pdf&accounts="+id.String(), 200)
		}
		if len(got.Data) != 1 && id != f.owner {
			t.Fatal(got.raw)
		}
		if id != f.solo && (strings.Contains(got.raw, "secret-draft") || strings.Contains(got.raw, "hidden@") || strings.Contains(got.raw, "starred")) {
			t.Fatal("another account's metadata leaked", got.raw)
		}
		i := slices.IndexFunc(got.Data, func(e categoryEntry) bool { return e.ID == "same" })
		return got.Data[i]
	}
	if e := only(f.owner); e.Name != "plan.pdf" || e.Source != "shared_with_me" || e.Prefix != "" || e.ParentID != "p" || !e.ReadOnly {
		t.Fatal(e)
	}
	if e := only(f.editor); e.Name != "plan.pdf" || e.Source != "my_drive" || e.Prefix != "Folder/" || e.ParentID != "other" || e.ReadOnly {
		t.Fatal(e)
	}
	if e := only(f.solo); e.Name != "secret-draft.pdf" || e.Owner != "hidden@example.invalid" || !e.Starred {
		t.Fatal(e)
	}
	// Searching for a name only another account saw must not match.
	if got := f.list(f.ws, "?category=pdf&q=secret&accounts="+f.owner.String()+","+f.editor.String(), 200); len(got.Data) != 0 {
		t.Fatal(got.raw)
	}
	// A workspace never references another workspace's objects.
	if n := f.number(`SELECT count(*) FROM category_access x JOIN category_objects o ON o.id=x.object_id JOIN storage_accounts a ON a.id=x.account_id WHERE a.workspace_id<>o.workspace_id`); n != 0 {
		t.Fatal(n)
	}
	// A rename seen by one account leaves the other on its own snapshot.
	renamed := dedupeFile("same", "renamed.pdf", "root1")
	f.mustPublish(f.owner, categoryBatch{Delta: true, Files: []DriveEntry{renamed}})
	if only(f.owner).Name != "renamed.pdf" || only(f.editor).Name != "plan.pdf" {
		t.Fatal("stale snapshot changed")
	}
	f.collect()
	f.consistent()
}

func TestCategoryDedupeCollect(t *testing.T) {
	f := setupPoolCategories(t)
	files := []DriveEntry{dedupeFile("a1", "a.pdf"), dedupeFile("b1", "b.pdf")}
	gen := uuid.New()
	for _, id := range []uuid.UUID{f.owner, f.editor} {
		f.mustPublish(id, categoryBatch{Generation: gen, Complete: true, Files: files})
	}
	version := func() int64 { return f.number("SELECT sum(xmin::text::bigint) FROM category_access") }
	before := version()
	f.mustPublish(f.owner, categoryBatch{Generation: gen, Files: files})
	if version() != before || f.number("SELECT count(*) FROM category_orphans") != 0 {
		t.Fatal("unchanged files were rewritten")
	}
	f.mustPublish(f.owner, categoryBatch{Delta: true, Removed: []string{"a1"}})
	f.collect()
	if f.objects() != 2 {
		t.Fatal("collected a file another account still sees")
	}
	// A publisher holds the object, so the collector must skip and retry it.
	f.mustPublish(f.editor, categoryBatch{Delta: true, Removed: []string{"a1"}})
	tx, err := f.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec("SELECT FROM category_objects WHERE workspace_id=$1 FOR KEY SHARE", f.ws); err != nil {
		t.Fatal(err)
	}
	f.collect()
	if f.objects() != 2 || f.number("SELECT count(*) FROM category_orphans") == 0 {
		t.Fatal("locked object collected or forgotten")
	}
	_ = tx.Rollback()
	f.collect()
	if f.objects() != 1 {
		t.Fatal("orphan survived", f.objects())
	}
	f.exec("UPDATE storage_accounts SET deleted_at=now() WHERE id=$1", f.owner)
	f.collect()
	if f.objects() != 1 {
		t.Fatal("soft delete removed a shared file")
	}
	f.exec("UPDATE storage_accounts SET deleted_at=now() WHERE id=$1", f.editor)
	f.source(f.solo) // the worker's own poll collects
	if f.objects() != 0 {
		t.Fatal("soft delete retained metadata")
	}
	f.consistent()
}

// Accounts publish, rename and drop the same files while the collector runs.
func TestCategoryDedupeConcurrent(t *testing.T) {
	f := setupPoolCategories(t)
	ids := []uuid.UUID{f.owner, f.editor, f.alias, f.solo}
	done := make(chan error, len(ids)+1)
	stop := make(chan struct{})
	for n, id := range ids {
		a := f.source(id)
		go func() {
			for round := range 25 {
				files := []DriveEntry{}
				for i := range 60 {
					if (i+round+n)%5 > 0 {
						files = append(files, dedupeFile(fmt.Sprint("f", i), fmt.Sprintf("v%d-%d.pdf", (round+n)%3, i), fmt.Sprint("d", (round+n+i)%7), "root1"))
					}
				}
				if n%2 == 1 {
					slices.Reverse(files)
				}
				st, err := f.pg.Read(t.Context(), a)
				if err == nil {
					err = f.pg.Write(t.Context(), a, st, categoryBatch{Generation: uuid.New(), Complete: true, Files: files})
				}
				if err != nil {
					done <- fmt.Errorf("account %d round %d: %w", n, round, err)
					return
				}
			}
			done <- nil
		}()
	}
	go func() {
		for {
			select {
			case <-stop:
				done <- nil
				return
			default:
				if _, err := f.db.Exec("SELECT collect_category_objects(50),collect_category_paths(5)"); err != nil {
					done <- err
					return
				}
			}
		}
	}()
	var failed error
	for range ids {
		failed = errors.Join(failed, <-done)
	}
	close(stop)
	if failed = errors.Join(failed, <-done); failed != nil {
		t.Fatal(failed)
	}
	f.collect()
	f.consistent()
	for _, id := range ids {
		if n := f.number("SELECT file_count FROM category_scans WHERE account_id=$1", id); n != 48 {
			t.Fatal(n)
		}
	}
}

func TestCategoryDedupeMigration(t *testing.T) {
	f := setupPoolCategories(t)
	f.exec(`INSERT INTO providers(slug,name,protocol,auth_type) VALUES('s3','S3','s3_compatible','access_key') ON CONFLICT(slug) DO NOTHING`)
	var s3 uuid.UUID
	if err := f.db.QueryRow(`INSERT INTO storage_accounts(organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,status)
 SELECT organization_id,workspace_id,(SELECT id FROM providers WHERE slug='s3'),owner_user_id,'s3','dedupe-s3','active' FROM storage_accounts WHERE id=$1 RETURNING id`, f.owner).Scan(&s3); err != nil {
		t.Fatal(err)
	}
	odd := dedupeFile("odd", `Ünï "q" \ 'x' /.pdf`, "root1", "deep")
	odd.Starred = true
	f.mustPublish(f.owner, categoryBatch{Complete: true, Files: []DriveEntry{odd, dedupeFile("x", "x.pdf")}})
	odd.Starred = false
	f.mustPublish(f.editor, categoryBatch{Complete: true, Files: []DriveEntry{odd, dedupeFile("x", "older.pdf")}})
	f.mustPublish(s3, categoryBatch{Complete: true, Files: []DriveEntry{{Name: "x.pdf", Prefix: "d/", Type: "file"}}})
	f.mustPublish(f.solo, categoryBatch{Complete: true})
	// Plain inserts written against the former table still work.
	legacy := `INSERT INTO category_files(account_id,object_key,generation,category,search_name,entry) VALUES($1,$2,gen_random_uuid(),'audio','seed',$3)`
	f.exec(legacy, f.solo, "seed", `{}`)
	f.exec(legacy, s3, "seed", `{"id":"seed"}`)
	if _, err := f.db.Exec(legacy, f.solo, "seed", `{"name":"again"}`); err == nil {
		t.Fatal("duplicate legacy insert accepted")
	}
	f.collect()
	f.consistent()
	snapshot := func() (s string) {
		t.Helper()
		if err := f.db.QueryRow(`SELECT (SELECT jsonb_agg(to_jsonb(f) ORDER BY account_id,object_key) FROM category_files f)::text
 ||(SELECT jsonb_agg(jsonb_build_array(account_id,file_count,revision) ORDER BY account_id) FROM category_scans)::text
 ||(SELECT jsonb_agg(to_jsonb(c) ORDER BY account_id,source,scan_drive) FROM category_source_counts c)::text`).Scan(&s); err != nil {
			t.Fatal(err)
		}
		return
	}
	before := snapshot()
	files := f.objects()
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
	// Migrations 26 to 36 leave these tables alone, so skip over them. Forcing
	// also covers harnesses that apply the schema by psql, without a version row.
	for i, step := range []func() error{
		func() error { return errors.Join(m.Force(latest), m.Migrate(36)) },
		func() error { return errors.Join(m.Force(25), m.Steps(-1)) },
		func() error { return m.Steps(1) },
		func() error { return m.Steps(-1) },
		func() error { return m.Steps(1) },
		func() error { return errors.Join(m.Force(36), m.Up()) },
		func() error { return m.Migrate(36) },
		func() error { return m.Up() },
	} {
		if err = step(); err != nil {
			t.Fatal(i, err)
		}
		if got := snapshot(); got != before {
			t.Fatalf("step %d changed data\n%s\n%s", i, before, got)
		}
	}
	if f.objects() != files {
		t.Fatal(f.objects(), files)
	}
	f.consistent()
	// Counters keep working on the recreated triggers.
	f.mustPublish(f.owner, categoryBatch{Delta: true, Removed: []string{"x"}})
	f.collect()
	f.consistent()
}
