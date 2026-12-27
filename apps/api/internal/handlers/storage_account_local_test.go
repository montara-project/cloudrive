package handlers

import (
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"

	"github.com/google/uuid"
)

func TestLocalAccountPolicy(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	application := &app.Application{DB: db}
	application.Repositories = repositories.New(application.Config.App, db, nil)
	h := storageAccountHandler{app: application}
	c := t.Context()
	uid := uuid.New()
	if _, err = db.Exec(`CREATE TABLE users(id TEXT,role TEXT);
 CREATE TABLE providers(protocol TEXT,deleted_at TIMESTAMP);
 INSERT INTO providers VALUES ('local',NULL),('smb',NULL);`); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("INSERT INTO users VALUES(?, 'user')", uid); err != nil {
		t.Fatal(err)
	}
	p := models.Provider{Protocol: "local", IsActive: true}
	creds := json.RawMessage(`{"subfolder":"account"}`)
	root := t.TempDir()
	if err = os.Mkdir(filepath.Join(root, "account"), 0700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("LOCAL_STORAGE_ROOT", root)
	if count, err := application.Repositories.Provider.Count(t.Context()); err != nil || count != 2 {
		t.Fatal(count, err)
	}
	if err = h.validateLocal(c, uid, p, creds); !errors.Is(err, apperr.ErrForbidden) {
		t.Fatalf("ordinary org admin: %v", err)
	}
	if _, err = db.Exec("UPDATE users SET role='super_user'"); err != nil {
		t.Fatal(err)
	}
	if err = h.validateLocal(c, uid, p, creds); err != nil {
		t.Fatal(err)
	}
	if err = h.validateLocal(c, uid, p, json.RawMessage(`{"subfolder":"../other"}`)); err == nil {
		t.Fatal("traversal")
	}
	t.Setenv("LOCAL_STORAGE_ROOT", "")
	if count, err := application.Repositories.Provider.Count(t.Context()); err != nil || count != 1 {
		t.Fatal(count, err)
	}
	if err = h.validateLocal(c, uid, p, creds); !errors.Is(err, apperr.ErrForbidden) {
		t.Fatal(err)
	}
}
