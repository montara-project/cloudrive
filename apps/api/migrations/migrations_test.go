package migrations

import (
	"testing"

	"github.com/golang-migrate/migrate/v4/source/iofs"
)

func TestEmbeddedMigrationVersions(t *testing.T) {
	if _, err := iofs.New(FS, "."); err != nil {
		t.Fatal(err)
	}
}
