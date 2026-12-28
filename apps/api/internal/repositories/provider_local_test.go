package repositories

import (
	"database/sql"
	"testing"

	"cloudrive/api/internal/config"
	"cloudrive/api/internal/seeders"
)

func TestLocalCatalog(t *testing.T) {
	db, err := sql.Open("pgx", reposDatabase(t))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = (seeders.ProviderSeeder{DB: db}).Seed(); err != nil {
		t.Fatal(err)
	}
	repo := New(config.ConfigApp{}, db, nil)
	for _, dir := range []string{"", t.TempDir(), ""} {
		t.Setenv("LOCAL_STORAGE_ROOT", dir)
		rows, err := repo.Provider.List(t.Context(), ListParams{Limit: 100})
		if err != nil {
			t.Fatal(err)
		}
		count, err := repo.Provider.Count(t.Context())
		if err != nil || int64(len(rows)) != count {
			t.Fatal(count, err)
		}
		found := false
		for _, p := range rows {
			if p.Protocol == "local" && p.Slug == "local" && p.IsActive {
				found = true
			}
		}
		if found != (dir != "") {
			t.Fatalf("unexpected Local availability %v", found)
		}
	}
}
