package handlers

import (
	"fmt"
	"os"
	"slices"
	"testing"
	"testing/synctest"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

// pagedBucket lists its keys three pages at a time from a non-Google source.
type pagedBucket struct {
	keys  []string
	calls int
}

func (b *pagedBucket) provider() scanProvider {
	return scanProvider{list: func(_, token string) (connectors.ListPage, error) {
		b.calls++
		var at int
		_, _ = fmt.Sscan(token, &at)
		size := (len(b.keys) + 2) / 3
		end := min(len(b.keys), at+size)
		var page connectors.ListPage
		for _, key := range b.keys[at:end] {
			page.Objects = append(page.Objects, connectors.Object{Key: key})
		}
		if end < len(b.keys) {
			page.IsTruncated, page.NextContinuationToken = true, fmt.Sprint(end)
		}
		return page, nil
	}}
}

func newBucket(files int) *pagedBucket {
	b := &pagedBucket{}
	for i := range files {
		b.keys = append(b.keys, fmt.Sprintf("file%04d.jpg", i))
	}
	return b
}

func TestCategoryQuietScan(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		bucket := newBucket(900)
		store := &indexFixture{rows: map[string]DriveEntry{}, gens: map[string]uuid.UUID{}}
		cycle := func(name string, calls, writes int) {
			t.Helper()
			bucket.calls, store.writes = 0, 0
			time.Sleep(6 * time.Hour)
			for {
				delay, err := bucket.provider().scanner(store).step(t.Context(), accountWithProvider{}, &categorySample{})
				if err != nil {
					t.Fatal(err)
				}
				if delay > 0 {
					break
				}
			}
			t.Logf("%-18s provider calls %d, row writes %d", name, bucket.calls, store.writes)
			if bucket.calls > calls || store.writes > writes {
				t.Errorf("%s exceeded its budget", name)
			}
			if len(store.rows) != len(bucket.keys) {
				t.Fatal("index differs", len(store.rows), len(bucket.keys))
			}
			for _, key := range bucket.keys {
				if _, ok := store.rows[key]; !ok {
					t.Fatal("missing", key)
				}
			}
		}
		cycle("first", 3, 900)
		cycle("second", 3, 900)
		cycle("quiet", 3, 0)
		cycle("still quiet", 3, 0)
		// A swap keeps the count but must still remove the old key.
		bucket.keys[5] = "swapped.jpg"
		cycle("swapped", 6, 902)
		// A bucket that changes on every cycle never pays for a second listing.
		for i := range 4 {
			bucket.keys = slices.Delete(bucket.keys, 0, 1)
			calls := 3
			if i == 0 {
				calls = 6
			}
			cycle("changing", calls, 1800)
		}
	})
}

func TestCategoryQuietPostgres(t *testing.T) {
	if os.Getenv("TEST_CATEGORY_DSN") == "" {
		t.Skip("set TEST_CATEGORY_DSN for category integration")
	}
	f := setupScale(t)
	pg := postgresCategories{f.db}
	id, pid := uuid.New(), uuid.New()
	f.exec("INSERT INTO providers(id,slug,name,protocol,auth_type) VALUES($1::uuid,$1::text,'test','s3_compatible','access_key')", pid)
	t.Cleanup(func() { f.exec("DELETE FROM providers WHERE id=$1", pid) })
	f.exec(`INSERT INTO storage_accounts(id,organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,status)
 VALUES($1,$2,$3,$4,$5,'quiet','quiet','active')`, id, f.org, f.ws, pid, f.uid)
	t.Cleanup(func() { f.exec("DELETE FROM storage_accounts WHERE id=$1", id) })
	list, err := pg.Accounts(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	at := slices.IndexFunc(list, func(a categoryAccount) bool { return a.ID == id })
	if at < 0 {
		t.Fatal("missing account")
	}
	bucket := newBucket(900)
	// Migration 25 turns category_files into a view without row versions.
	var table string
	if err := f.db.QueryRow("SELECT COALESCE(to_regclass('category_local_files'),'category_files'::regclass)::text").Scan(&table); err != nil {
		t.Fatal(err)
	}
	cycle := func() int {
		t.Helper()
		f.exec("UPDATE category_scans SET next_at=now() WHERE account_id=$1", id)
		var before string
		if err := f.db.QueryRow("SELECT pg_current_xact_id()::text").Scan(&before); err != nil {
			t.Fatal(err)
		}
		for {
			delay, err := bucket.provider().scanner(pg).step(t.Context(), list[at].accountWithProvider, &categorySample{})
			if err != nil {
				t.Fatal(err)
			}
			if delay > 0 {
				break
			}
		}
		var rows, written, counted int
		if err := f.db.QueryRow(`SELECT count(*),count(*) FILTER(WHERE xmin::text::bigint>$2::bigint),
 (SELECT file_count FROM category_scans WHERE account_id=$1) FROM `+table+` WHERE account_id=$1`, id, before).Scan(&rows, &written, &counted); err != nil {
			t.Fatal(err)
		}
		if rows != len(bucket.keys) || counted != rows {
			t.Fatal("index differs", rows, counted, len(bucket.keys))
		}
		return written
	}
	first, second, quiet := cycle(), cycle(), cycle()
	bucket.keys[7] = "swapped.jpg"
	t.Log("rows written: first", first, "second", second, "quiet", quiet, "swapped", cycle())
	if first != 900 || quiet != 0 {
		t.Error("quiet scan rewrote rows")
	}
}
