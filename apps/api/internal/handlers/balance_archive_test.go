package handlers

import (
	"context"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// bucket adds a cold account. Its provider reports no limit.
func (w *balanceWorld) bucket(name string) uuid.UUID {
	id := uuid.New()
	w.exec(`INSERT INTO storage_accounts(id,organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,status)
 SELECT $1,$2,$3,id,$4,$5,$6,'active' FROM providers WHERE slug='s3_compatible'`, id, w.org, w.ws, w.uid, name, id.String())
	w.t.Cleanup(func() { w.exec("DELETE FROM storage_accounts WHERE id=$1", id) })
	w.users[id] = "s3:" + name
	return id
}

func archivePolicy(target uuid.UUID, types ...string) fiber.Map {
	return fiber.Map{"enabled": true, "interval_hours": 24, "trigger_percent": 90, "target_percent": 70, "min_size_bytes": 1 << 20, "min_age_days": 180,
		"max_items": 2, "destination_account_ids": []uuid.UUID{}, "shared_files": "ownership", "archive_target_account_id": target, "archive_types": types}
}

func TestBalanceArchivePostgres(t *testing.T) {
	w := setupBalance(t)
	source := w.account("source", 1000, 10000) // far below every level
	w.account("roomy", 0, 10000)
	cold := w.bucket("Glacier")
	for _, id := range []string{"a", "b", "c"} {
		w.file(source, id, 100)
	}
	w.file(source, "shared", 900).Shared = true
	w.file(source, "young", 800).ModifiedAt = time.Now()
	w.file(source, "small", 0)
	doc := w.file(source, "doc", 700)
	doc.Name = "doc.pdf"
	w.exec(`UPDATE category_objects SET entry=jsonb_set(entry,'{name}','"doc.pdf"') WHERE object_key=$1`, categoryObjectKey("doc"))

	// The real capacity feature also names the bucket and reports no limit.
	if room, err := (balanceCenter{&s3GatewayHandler{app: w.app}}).Room(t.Context(), w.ws, cold); err != nil || room.Known || room.Identity == "" {
		t.Fatal(room, err)
	}

	policy := "/policies/" + source.String()
	var saved balancePolicy
	w.call("PUT", policy, archivePolicy(cold, "BIN"), 200, &saved)
	if saved.Archive == nil || *saved.Archive != cold || *saved.ArchiveName != "Glacier" || len(saved.Types) != 1 || saved.Types[0] != "bin" {
		t.Fatalf("%+v", saved)
	}
	p := w.proposal(source)
	// a, b, c, shared and young match in the index. Two fit the proposal.
	if p.Kind != "archive" || len(p.Items) != 2 || p.Matched != 5 || p.MatchedBytes != 2000*balanceMiB || p.Estimated != 200*balanceMiB {
		t.Fatalf("%+v", p)
	}
	ids := []uuid.UUID{}
	for _, i := range p.Items {
		if *i.Destination != cold || *i.Provider != "s3_compatible" || i.Method != "transfer" || i.Shared {
			t.Errorf("%+v", i)
		}
		ids = append(ids, i.ID)
	}
	if len(w.jobs)+len(w.writes) != 0 {
		t.Fatal("a dry run must not change anything")
	}
	path := "/proposals/" + p.ID.String() + "/approve"
	w.call("POST", path, fiber.Map{"item_ids": ids}, 400, nil)
	w.call("POST", path, fiber.Map{"item_ids": ids, "confirm": true}, 200, &p)
	if len(w.jobs) != 1 || p.Items[0].State != "submitted" || p.Items[1].State != "submitted" {
		t.Fatalf("%+v %+v", w.jobs, p.Items)
	}
	for _, j := range w.jobs {
		if j.Destination != cold || j.Folder != "" || len(j.Items) != 2 || j.Items[0].MD5 == "" {
			t.Errorf("%+v", j)
		}
	}
	// The schedule only proposes. A reconnected target stops the approval.
	if ran, err := w.b.runDue(context.Background()); !ran || err != nil {
		t.Fatal(ran, err)
	}
	var list []balanceProposal
	w.call("GET", "/proposals?limit=1", nil, 200, &list)
	if list[0].Kind != "archive" || list[0].State != "open" || len(w.jobs) != 1 {
		t.Fatalf("%+v", list)
	}
	w.call("GET", "/proposals/"+list[0].ID.String(), nil, 200, &p)
	w.exec("UPDATE storage_accounts SET category_epoch=gen_random_uuid() WHERE id=$1", cold)
	w.call("POST", "/proposals/"+p.ID.String()+"/approve", fiber.Map{"item_ids": []uuid.UUID{p.Items[0].ID}, "confirm": true}, 200, &p)
	if p.Items[0].Reason != "destination_changed" || len(w.jobs) != 1 {
		t.Fatalf("%+v", p.Items)
	}
	w.call("PUT", policy, archivePolicy(source), 400, nil)
	w.call("PUT", policy, archivePolicy(uuid.New()), 404, nil)
	w.call("PUT", policy, archivePolicy(cold, "a_b"), 400, nil)
	// Without a target it is a balance rule again.
	body := archivePolicy(cold, "bin")
	delete(body, "archive_target_account_id")
	w.call("PUT", policy, body, 200, &saved)
	if saved.Archive != nil || len(saved.Types) != 0 {
		t.Fatalf("%+v", saved)
	}
	w.call("POST", "/proposals", fiber.Map{"source_account_id": source}, 409, nil)
}

func TestBalanceArchiveUnlimitedSourceAndGoogleTargetPostgres(t *testing.T) {
	w := setupBalance(t)
	source := w.account("source", 1000, 10000)
	w.quota["source"] = connectors.PoolQuota{Usage: 1000 * balanceMiB}
	target := w.account("target", 6000, 10000)
	w.file(source, "fits", 500)
	w.file(source, "toobig", 1500)
	w.call("PUT", "/policies/"+source.String(), archivePolicy(target), 200, nil)
	if p := w.proposal(source); len(p.Items) != 1 || p.Items[0].FileID != "fits" || p.Total != 0 || p.Target != 500*balanceMiB {
		t.Fatalf("a Google archive keeps its own target level: %+v", p)
	}
}
