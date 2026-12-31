package handlers

import (
	"sort"
	"testing"
	"time"

	"golang.org/x/text/collate"
	"golang.org/x/text/language"
)

func TestCompareDriveEntriesOrder(t *testing.T) {
	entries := []DriveEntry{
		{Name: "folder 10", Type: "folder", AccountID: "b", ID: "10"},
		{Name: "beta", Type: "file", AccountID: "a", ID: "f3", LastModified: time.Unix(3, 0)},
		{Name: "Zebra", Type: "folder", AccountID: "b", ID: "z"},
		{Name: "yam", Type: "file", AccountID: "a", ID: "f5", LastModified: time.Unix(3, 500)},
		{Name: "folder 2", Type: "folder", AccountID: "b", ID: "2"},
		{Name: "Éclair", Type: "folder", AccountID: "b", ID: "e"},
		{Name: "alpha", Type: "file", AccountID: "a", ID: "f4", LastModified: time.Unix(3, 0)},
		{Name: "folder 2", Type: "folder", AccountID: "a", ID: "1"},
		{Name: "apple", Type: "file", AccountID: "a", ID: "f2", LastModified: time.Unix(2, 0)},
		{Name: "strudel", Type: "file", AccountID: "a", ID: "f1", LastModified: time.Unix(1, 0)},
	}
	collator := collate.New(language.Und, collate.Loose, collate.Numeric)
	sort.Slice(entries, func(i, j int) bool {
		return compareDriveEntries(collator, entries[i], entries[j]) < 0
	})
	got := make([]string, len(entries))
	for i, e := range entries {
		got[i] = e.Name + "/" + e.AccountID + "/" + e.ID
	}
	want := []string{
		"Éclair/b/e",
		"folder 2/a/1",
		"folder 2/b/2",
		"folder 10/b/10",
		"Zebra/b/z",
		"yam/a/f5",
		"alpha/a/f4",
		"beta/a/f3",
		"apple/a/f2",
		"strudel/a/f1",
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("entry %d: got %q, want %q (all: %v)", i, got[i], want[i], got)
		}
	}
	folder := func(name string) DriveEntry { return DriveEntry{Name: name, Type: "folder"} }
	if compareDriveEntries(collator, folder("Folder"), folder("folder")) >= 0 {
		t.Fatal("case variants must order deterministically by raw name")
	}
	if compareDriveEntries(collator, folder("café"), folder("cafe\u0301")) == 0 {
		t.Fatal("composed and decomposed accents must order deterministically")
	}
}
