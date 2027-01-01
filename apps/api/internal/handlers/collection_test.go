package handlers

import (
	"encoding/json"
	"io"
	"net/http/httptest"
	"strings"
	"testing"

	"cloudrive/api/internal/models"
	"cloudrive/api/migrations"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func TestCollectionPostgres(t *testing.T) {
	f := setupPools(t) // the user is an admin
	(&collectionHandler{app: f.app}).Register(f.api, func(c fiber.Ctx) error { return c.Next() })
	foreign := f.account(f.other, "solo", known(1, 1))
	call := func(ws uuid.UUID, method, path, body string, status int, out any) {
		t.Helper()
		req := httptest.NewRequest(method, "/workspaces/"+ws.String()+"/collections"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if strings.HasSuffix(path, "?outsider") {
			req.Header.Set("X-Outsider", "yes")
		}
		res, err := f.api.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		raw, _ := io.ReadAll(res.Body)
		if res.StatusCode != status {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, res.StatusCode, status, raw)
		}
		if out != nil {
			if err := json.Unmarshal(raw, out); err != nil {
				t.Fatal(err)
			}
		}
	}

	var made struct{ Data models.Collection }
	call(f.ws, "POST", "", `{"name":"  Taxes 2026 "}`, 201, &made)
	if made.Data.Name != "Taxes 2026" {
		t.Fatalf("name %q", made.Data.Name)
	}
	one := "/" + made.Data.ID.String()
	call(f.ws, "POST", "", `{"name":"TAXES 2026"}`, 409, nil)
	call(f.other, "POST", "", `{"name":"Taxes 2026"}`, 201, nil) // names are per workspace
	call(f.ws, "POST", "", `{"name":" "}`, 400, nil)
	call(f.ws, "POST", "", `{"name":"`+strings.Repeat("a", 101)+`"}`, 400, nil)

	item := func(account uuid.UUID, rest string) string {
		return `{"account_id":"` + account.String() + `",` + rest + `}`
	}
	type list struct {
		Data     []models.CollectionItem
		Metadata struct {
			Total int
			Name  string
		}
	}
	items := func(want int) list {
		t.Helper()
		var out list
		call(f.ws, "GET", one+"/items", "", 200, &out)
		if len(out.Data) != want || out.Metadata.Total != want {
			t.Fatalf("got %+v, want %d items", out, want)
		}
		return out
	}
	var added struct{ Data struct{ ID uuid.UUID } }
	call(f.ws, "POST", one+"/items", item(f.owner, `"file_id":"g1","key":"a/b.pdf","name":"b.pdf","mime_type":"application/pdf","size_bytes":5`), 201, &added)
	first := added.Data.ID
	// The same Google file after a rename stays one item.
	call(f.ws, "POST", one+"/items", item(f.owner, `"file_id":"g1","key":"a/c.pdf","name":"c.pdf","size_bytes":6`), 201, &added)
	if added.Data.ID != first {
		t.Fatal("the same file was added twice")
	}
	call(f.ws, "POST", one+"/items", item(f.editor, `"file_id":"g1","name":"c.pdf"`), 201, nil) // another account's view of it
	call(f.ws, "POST", one+"/items", item(f.solo, `"key":"`+strings.Repeat("d/", 2000)+`x","name":"x","is_folder":true`), 201, nil)
	got := items(3)
	if last := got.Data[2]; last.Name != "c.pdf" || *last.SizeBytes != 6 || last.Key != "a/c.pdf" || last.AccountName != "owner" || got.Metadata.Name != "Taxes 2026" {
		t.Fatalf("%+v", got)
	}

	for _, body := range []string{
		item(f.owner, `"name":"x"`), item(f.owner, `"key":"../x","name":"x"`), item(f.owner, `"key":"a","name":""`),
		item(f.owner, `"key":"a","name":"a","size_bytes":-1`), `{"key":"a","name":"a"}`, `[]`,
	} {
		call(f.ws, "POST", one+"/items", body, 400, nil)
	}
	// Accounts, collections and items of another workspace do not exist here.
	call(f.ws, "POST", one+"/items", item(foreign, `"key":"a","name":"a"`), 404, nil)
	call(f.other, "POST", one+"/items", item(foreign, `"key":"a","name":"a"`), 404, nil)
	call(f.other, "GET", one+"/items", "", 404, nil)
	call(f.other, "PATCH", one, `{"name":"stolen"}`, 404, nil)
	call(f.other, "DELETE", one+"/items/"+first.String(), "", 404, nil)
	call(f.other, "DELETE", one, "", 404, nil)
	call(f.ws, "GET", "?outsider", "", 403, nil)
	call(f.ws, "GET", one+"/items?outsider", "", 403, nil)

	// A disconnected account hides its items until it is connected again.
	f.exec("UPDATE storage_accounts SET status='revoked' WHERE id=$1", f.owner)
	items(2)
	var all struct{ Data []models.Collection }
	call(f.ws, "GET", "", "", 200, &all)
	if len(all.Data) != 1 || all.Data[0].ItemCount != 2 {
		t.Fatalf("%+v", all)
	}
	call(f.ws, "POST", one+"/items", item(f.owner, `"key":"a","name":"a"`), 404, nil)
	f.exec("UPDATE storage_accounts SET status='active' WHERE id=$1", f.owner)
	items(3)

	// Members only read.
	f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
	items(3)
	call(f.ws, "POST", "", `{"name":"x"}`, 403, nil)
	call(f.ws, "PATCH", one, `{"name":"x"}`, 403, nil)
	call(f.ws, "DELETE", one, "", 403, nil)
	call(f.ws, "POST", one+"/items", item(f.owner, `"key":"a","name":"a"`), 403, nil)
	call(f.ws, "DELETE", one+"/items/"+first.String(), "", 403, nil)
	f.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1", f.org)

	call(f.ws, "PATCH", one, `{"name":"Tax"}`, 204, nil)
	call(f.ws, "DELETE", one+"/items/"+first.String(), "", 204, nil)
	call(f.ws, "DELETE", one+"/items/"+first.String(), "", 404, nil)
	if items(2).Metadata.Name != "Tax" {
		t.Fatal("not renamed")
	}
	call(f.ws, "DELETE", one, "", 204, nil)
	var left int
	if err := f.db.QueryRow("SELECT count(*) FROM collection_items WHERE collection_id=$1", made.Data.ID).Scan(&left); err != nil || left != 0 {
		t.Fatal(left, err)
	}
}

// Runs migration 45 down and up in a transaction, so nothing else is affected.
func TestCollectionMigrationPostgres(t *testing.T) {
	f := setupScale(t)
	tx, err := f.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	step := func(file string, want int) {
		t.Helper()
		query, err := migrations.FS.ReadFile("000045_create_collections." + file + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		var tables int
		if _, err := tx.Exec(string(query)); err != nil {
			t.Fatal(file, err)
		}
		if err := tx.QueryRow("SELECT count(*) FROM pg_tables WHERE tablename IN ('collections','collection_items')").Scan(&tables); err != nil || tables != want {
			t.Fatal(file, tables, err)
		}
	}
	step("down", 0)
	step("up", 2)
	step("down", 0)
}
