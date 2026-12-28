package handlers

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func TestCategoryStoragePostgres(t *testing.T) {
	f := setupScale(t)
	f.app.DB = f.db
	h := s3GatewayHandler{app: f.app}
	f.api.Get("/:wsId/storage", h.categoryStorage(false))
	f.api.Post("/:wsId/storage", h.categoryStorage(true))
	type sample struct {
		Measured time.Time `json:"measured_at"`
		Entries  int64
		Unique   int64 `json:"unique_files"`
		Bytes    int64 `json:"estimated_bytes"`
	}
	call := func(method string, ws uuid.UUID, query string, status int) []sample {
		t.Helper()
		req := httptest.NewRequest(method, "/"+ws.String()+"/storage"+query, nil)
		if strings.Contains(query, "outsider") {
			req.Header.Set("X-Outsider", "yes")
		}
		res, err := f.api.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		body, _ := io.ReadAll(res.Body)
		if res.StatusCode != status {
			t.Fatalf("%s %s: %d %s", method, query, res.StatusCode, body)
		}
		var out struct{ Data []sample }
		if status == 200 {
			if err := json.Unmarshal(body, &out); err != nil {
				t.Fatal(err)
			}
		}
		return out.Data
	}
	// Rows with the same keys in every account, so only Google may merge them.
	seed := func(ws uuid.UUID, slug string, files int) {
		t.Helper()
		id := uuid.New()
		f.exec(`INSERT INTO storage_accounts(id,organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,status)
 SELECT $1::uuid,$2,$3,id,$4,'fixture',$1::text,'active' FROM providers WHERE slug=$5`, id, f.org, ws, f.uid, slug)
		t.Cleanup(func() { f.exec("DELETE FROM storage_accounts WHERE id=$1", id) })
		f.exec(`INSERT INTO category_scans(account_id,revision,generation,indexed,failure,partial) VALUES($1,1,$1,true,'',false)`, id)
		f.exec(`INSERT INTO category_files(account_id,object_key,generation,category,search_name,entry)
 SELECT $1,'key'||i,$1,'pdf','a.pdf','{"name":"a.pdf"}' FROM generate_series(1,$2::int) i`, id, files)
	}
	seed(f.ws, "google_drive", 40)
	seed(f.ws, "google_drive", 30)
	seed(f.ws, "local", 5)
	seed(f.ws, "local", 5)
	seed(f.other, "google_drive", 240)

	for _, method := range []string{"GET", "POST"} {
		call(method, f.ws, "", 403)
		call(method, f.ws, "?outsider", 403)
	}
	var stored int
	if err := f.db.QueryRow("SELECT count(*) FROM category_storage_samples WHERE workspace_id=$1", f.ws).Scan(&stored); err != nil || stored != 0 {
		t.Fatal("denied request measured", stored, err)
	}
	f.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1", f.org)
	if got := call("GET", f.ws, "", 200); len(got) != 0 {
		t.Fatal("reading must not measure", got)
	}
	f.exec(`INSERT INTO category_storage_samples SELECT $1,(now() AT TIME ZONE 'UTC')::date-n,now()-n*interval '1 day',1,1,1 FROM unnest(ARRAY[29,30,31]) n`, f.ws)
	got := call("POST", f.ws, "", 200)
	if len(got) != 2 || got[0].Entries != 1 {
		t.Fatal("expected one retained day and today", got)
	}
	first := got[1]
	if first.Entries != 80 || first.Unique != 50 {
		t.Fatal(first)
	}
	// Shares of two workspaces are proportional and never exceed the tables.
	other := call("POST", f.other, "", 200)[0]
	var size int64
	if err := f.db.QueryRow("SELECT " + categoryStorageSize).Scan(&size); err != nil {
		t.Fatal(err)
	}
	if first.Bytes <= 0 || other.Entries != 240 || other.Unique != 240 || other.Bytes < 2*first.Bytes || first.Bytes+other.Bytes > size+1 {
		t.Fatal(first, other, size)
	}

	// A manual refresh within a minute, and the sampler within six hours, reuse it.
	seed(f.ws, "local", 1)
	if again := call("POST", f.ws, "", 200)[1]; again != first {
		t.Fatal("cooldown ignored", again)
	}
	age := func(interval string) {
		t.Helper()
		f.exec("UPDATE category_storage_samples SET measured_at=now()-$2::interval WHERE workspace_id=$1 AND day=(now() AT TIME ZONE 'UTC')::date", f.ws, interval)
	}
	age("5 hours")
	sampleCategoryStorage(t.Context(), f.db, slog.Default())
	if got = call("GET", f.ws, "", 200); got[1].Entries != 80 {
		t.Fatal("sampled too early", got)
	}
	age("7 hours")
	sampleCategoryStorage(t.Context(), f.db, slog.Default())
	if got = call("GET", f.ws, "", 200); len(got) != 2 || got[1].Entries != 81 || got[1].Unique != 51 {
		t.Fatal("same day must be replaced", got)
	}

	// The mounted sampler runs once the server listens and stops with it.
	age("7 hours")
	server := fiber.New()
	RegisterCategoryStorage(server, server, f.app, func(c fiber.Ctx) error { return c.Next() })
	stopped := make(chan error, 1)
	go func() { stopped <- server.Listen("127.0.0.1:0", fiber.ListenConfig{DisableStartupMessage: true}) }()
	sampled := false
	for deadline := time.Now().Add(5 * time.Second); !sampled && time.Now().Before(deadline); time.Sleep(20 * time.Millisecond) {
		if err := f.db.QueryRow("SELECT EXISTS(SELECT FROM category_storage_samples WHERE workspace_id=$1 AND measured_at>now()-interval '1 minute')", f.ws).Scan(&sampled); err != nil {
			t.Fatal(err)
		}
	}
	if err := server.Shutdown(); err != nil || !sampled {
		t.Fatal("sampler did not run", err)
	}
	if err := <-stopped; err != nil {
		t.Fatal(err)
	}

	// One measurement at a time per workspace.
	age("7 hours")
	tx, err := f.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if _, err = tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended('category_storage:'||$1::text,0))", f.ws); err != nil {
		t.Fatal(err)
	}
	if err = measureCategoryStorage(t.Context(), f.db, f.ws, 0); !errors.Is(err, errCategoryStorageBusy) {
		t.Fatal(err)
	}
	call("POST", f.ws, "", 409)
	_ = tx.Rollback()
	call("POST", f.ws, "", 200)
	f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
	call("GET", f.ws, "", 403)
}
