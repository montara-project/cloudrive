package handlers

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func TestPoolAutoRoleAndWorkspaceScopingPostgres(t *testing.T) {
	f, s := setupAuto(t)
	s.pages[f.owner] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{suggestFolder("auth1", "Auth", "p-owner", "Owner", "o@example.com", true, true, true, true)}},
	}
	s.pages[f.editor] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{suggestFolder("auth1", "Auth", "p-owner", "Owner", "", false, true, true, true)}},
	}
	s.setInspect(f.owner, "auth1", autoInspectFolder("auth1", "Auth", "p-owner", "p-owner", true, true, true, true, known(100, 40)))
	s.setInspect(f.editor, "auth1", autoInspectFolder("auth1", "Auth", "p-owner", "p-editor", false, false, true, true, known(100, 40)))

	// Outsider and member denied on both routes.
	f.call("POST", "/auto?outsider", nil, 403, nil)
	f.call("GET", "/disabled?outsider", nil, 403, nil)
	f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
	f.call("POST", "/auto", nil, 403, nil)
	f.call("GET", "/disabled", nil, 403, nil)
	f.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1", f.org)

	// Demotion during PoolInspect aborts with 403 and creates nothing.
	var once sync.Once
	s.inspectHook = func(account uuid.UUID, folder string) {
		if account == f.owner && folder == "auth1" {
			once.Do(func() {
				f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
			})
		}
	}
	f.call("POST", "/auto", nil, 403, nil)
	f.exec("UPDATE organization_members SET role='owner' WHERE organization_id=$1", f.org)
	if len(f.listPools()) != 0 {
		t.Fatal("pool created after caller demotion")
	}
}

func TestPoolAutoStaleLiveChecksAndPartialErrorsPostgres(t *testing.T) {
	f, s := setupAuto(t)
	s.pages[f.owner] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{
			suggestFolder("not-mydrive", "SharedDrive", "p-owner", "Owner", "o@example.com", true, true, true, true),
			suggestFolder("now-viewer", "Downgraded", "p-owner", "Owner", "o@example.com", true, true, true, true),
			suggestFolder("alias-owner", "SameUser", "p-owner", "Owner", "o@example.com", true, true, true, true),
			suggestFolder("owner-moved", "OwnerMoved", "p-owner", "Owner", "o@example.com", true, true, true, true),
			suggestFolder("quota-owner", "QuotaOwner", "p-owner", "Owner", "o@example.com", true, true, true, true),
			suggestFolder("partial-extra", "PartialExtra", "p-owner", "Owner", "o@example.com", true, true, true, true),
		}},
	}
	s.pages[f.editor] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{
			suggestFolder("not-mydrive", "SharedDrive", "p-owner", "Owner", "", false, true, true, true),
			suggestFolder("now-viewer", "Downgraded", "p-owner", "Owner", "", false, true, true, true),
			suggestFolder("alias-owner", "SameUser", "p-owner", "Owner", "", false, true, true, true),
			suggestFolder("owner-moved", "OwnerMoved", "p-owner", "Owner", "", false, true, true, true),
			suggestFolder("quota-owner", "QuotaOwner", "p-owner", "Owner", "", false, true, true, true),
			suggestFolder("partial-extra", "PartialExtra", "p-owner", "Owner", "", false, true, true, true),
		}},
	}
	s.pages[f.alias] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{
			suggestFolder("partial-extra", "PartialExtra", "p-owner", "Owner", "", false, true, true, true),
		}},
	}

	// 1. Not in My Drive.
	s.setInspect(f.owner, "not-mydrive", autoInspectFolder("not-mydrive", "SharedDrive", "p-owner", "p-owner", true, false, true, true, known(100, 40)))
	s.setInspect(f.editor, "not-mydrive", autoInspectFolder("not-mydrive", "SharedDrive", "p-owner", "p-editor", false, false, true, true, known(100, 40)))
	// 2. Editor downgraded to viewer.
	s.setInspect(f.owner, "now-viewer", autoInspectFolder("now-viewer", "Downgraded", "p-owner", "p-owner", true, true, true, true, known(100, 40)))
	s.setInspect(f.editor, "now-viewer", autoInspectFolder("now-viewer", "Downgraded", "p-owner", "p-editor", false, false, true, false, known(100, 40)))
	// 3. Collaborator reveals same permission_id as owner.
	s.setInspect(f.owner, "alias-owner", autoInspectFolder("alias-owner", "SameUser", "p-owner", "p-owner", true, true, true, true, known(100, 40)))
	s.setInspect(f.editor, "alias-owner", autoInspectFolder("alias-owner", "SameUser", "p-owner", "p-owner", false, false, true, true, known(100, 40)))
	// 4. Owner mismatch between accounts.
	s.setInspect(f.owner, "owner-moved", autoInspectFolder("owner-moved", "OwnerMoved", "p-owner", "p-owner", true, true, true, true, known(100, 40)))
	s.setInspect(f.editor, "owner-moved", autoInspectFolder("owner-moved", "OwnerMoved", "p-other", "p-editor", false, false, true, true, known(100, 40)))
	// 5. Transient quota error on owner prevents create and sets partial.
	s.setInspectErr(f.owner, "quota-owner", connectors.ErrGoogleQuota)
	s.setInspect(f.editor, "quota-owner", autoInspectFolder("quota-owner", "QuotaOwner", "p-owner", "p-editor", false, false, true, true, known(100, 40)))
	// 6. Valid owner + editor + extra account with transient error -> defer until rescan (no subset pool).
	s.setInspect(f.owner, "partial-extra", autoInspectFolder("partial-extra", "PartialExtra", "p-owner", "p-owner", true, true, true, true, known(100, 40)))
	s.setInspect(f.editor, "partial-extra", autoInspectFolder("partial-extra", "PartialExtra", "p-owner", "p-editor", false, false, true, true, known(100, 40)))
	s.setInspectErr(f.alias, "partial-extra", connectors.ErrPoolUnavailable)

	res := f.auto()
	if res.Created != 0 || res.Skipped != 6 || !res.Partial {
		t.Fatalf("expected transient error to defer partial-extra: %+v", res)
	}
	if pools := f.listPools(); len(pools) != 0 {
		t.Fatalf("must not create subset pool on transient editor error, got %+v", pools)
	}
	// Once transient error clears on rescan, folder is created with all eligible accounts.
	s.setInspectErr(f.alias, "partial-extra", nil)
	s.setInspect(f.alias, "partial-extra", autoInspectFolder("partial-extra", "PartialExtra", "p-owner", "p-alias", false, false, true, true, known(100, 40)))
	s.setInspectErr(f.owner, "quota-owner", nil)
	s.setInspect(f.owner, "quota-owner", autoInspectFolder("quota-owner", "QuotaOwner", "p-owner", "p-owner", true, true, true, true, known(100, 40)))
	resRetry := f.auto()
	if resRetry.Created != 2 || resRetry.Partial {
		t.Fatalf("expected deferred folders created cleanly on rescan: %+v", resRetry)
	}
	pools := f.listPools()
	if len(pools) != 2 {
		t.Fatalf("expected 2 pools after rescan, got %+v", pools)
	}
	for _, p := range pools {
		if p.FolderID == "partial-extra" && len(p.Members) != 3 {
			t.Fatalf("expected all 3 members on rescan, got %+v", p)
		}
	}

	// Account revoked during PoolInspect skips candidate and sets partial.
	s.pages = map[uuid.UUID]map[string]connectors.PoolPage{
		f.owner:  {"": {Items: []connectors.PoolFile{suggestFolder("rev1", "Revoked", "p-owner", "Owner", "o@example.com", true, true, true, true)}}},
		f.editor: {"": {Items: []connectors.PoolFile{suggestFolder("rev1", "Revoked", "p-owner", "Owner", "", false, true, true, true)}}},
	}
	s.setInspect(f.owner, "rev1", autoInspectFolder("rev1", "Revoked", "p-owner", "p-owner", true, true, true, true, known(100, 40)))
	s.setInspect(f.editor, "rev1", autoInspectFolder("rev1", "Revoked", "p-owner", "p-editor", false, false, true, true, known(100, 40)))
	var once sync.Once
	s.inspectHook = func(account uuid.UUID, folder string) {
		if account == f.owner && folder == "rev1" {
			once.Do(func() {
				f.exec("UPDATE storage_accounts SET status='revoked' WHERE id=$1", f.editor)
			})
		}
	}
	revRes := f.auto()
	if revRes.Created != 0 || revRes.Skipped != 1 || !revRes.Partial {
		t.Fatalf("expected revoked account race skipped+partial: %+v", revRes)
	}
	f.exec("UPDATE storage_accounts SET status='active' WHERE id=$1", f.editor)
	s.inspectHook = nil

	// All accounts failing during discovery returns 429 for quota and 502 otherwise.
	for _, id := range []uuid.UUID{f.owner, f.editor, f.alias, f.solo} {
		s.discErrs[id] = connectors.ErrGoogleQuota
	}
	f.call("POST", "/auto", nil, 429, nil)
	for _, id := range []uuid.UUID{f.owner, f.editor, f.alias, f.solo} {
		s.discErrs[id] = connectors.ErrGoogleAccountDenied
	}
	f.call("POST", "/auto", nil, 502, nil)
	s.discErrs = map[uuid.UUID]error{}

	// Concurrent DELETE vs manual Create on the same folder must never deadlock.
	var target poolView
	f.call("POST", "", fiber.Map{
		"name":               "LockOrder",
		"folder":             "rev1",
		"owner_account_id":   f.owner,
		"member_account_ids": []uuid.UUID{f.editor},
	}, 201, &target)
	statusOf := func(method, path string, body any) int {
		raw, err := json.Marshal(body)
		if err != nil {
			t.Error(err)
			return 0
		}
		req := httptest.NewRequest(method, "/"+f.ws.String()+"/pools"+path, strings.NewReader(string(raw)))
		resp, err := f.api.Test(req, fiber.TestConfig{Timeout: 10 * time.Second})
		if err != nil {
			t.Error(err)
			return 0
		}
		resp.Body.Close()
		return resp.StatusCode
	}
	var lockWG sync.WaitGroup
	delCode, createCode := make(chan int, 1), make(chan int, 1)
	lockWG.Go(func() { delCode <- statusOf("DELETE", "/"+target.ID.String(), nil) })
	lockWG.Go(func() {
		createCode <- statusOf("POST", "", fiber.Map{
			"name":               "LockOrder",
			"folder":             "rev1",
			"owner_account_id":   f.owner,
			"member_account_ids": []uuid.UUID{f.editor},
		})
	})
	lockWG.Wait()
	dStatus, cStatus := <-delCode, <-createCode
	if dStatus != 200 || (cStatus != 201 && cStatus != 409) {
		t.Fatalf("unexpected concurrent DELETE/Create statuses: delete=%d create=%d", dStatus, cStatus)
	}
	// If Delete ran last, folder must be suppressed; if Create ran last, pool exists and is not suppressed.
	var existsPool, existsDisabled bool
	if err := f.db.QueryRow(`SELECT EXISTS(SELECT 1 FROM storage_pools WHERE workspace_id=$1 AND folder_id='rev1'),
 EXISTS(SELECT 1 FROM storage_pool_disabled WHERE workspace_id=$1 AND folder_id='rev1')`, f.ws).Scan(&existsPool, &existsDisabled); err != nil {
		t.Fatal(err)
	}
	if existsPool == existsDisabled {
		t.Fatalf("inconsistent state after concurrent DELETE/Create: existsPool=%v existsDisabled=%v", existsPool, existsDisabled)
	}
}

func TestPoolAutoVerifyCapAndAliasPrioritizationPostgres(t *testing.T) {
	f, s := setupAuto(t)

	// Verify poolAutoMaxVerify cap marks partial and does not over-inspect.
	ownerItems := make([]connectors.PoolFile, 0, poolAutoMaxVerify+3)
	editorItems := make([]connectors.PoolFile, 0, poolAutoMaxVerify+3)
	for i := range poolAutoMaxVerify + 3 {
		id := fmt.Sprintf("cap-%02d", i)
		ownerItems = append(ownerItems, suggestFolder(id, id, "p-owner", "Owner", "o@example.com", true, true, true, true))
		editorItems = append(editorItems, suggestFolder(id, id, "p-owner", "Owner", "", false, true, true, true))
		s.setInspect(f.owner, id, autoInspectFolder(id, id, "p-owner", "p-owner", true, true, true, true, known(100, 40)))
		s.setInspect(f.editor, id, autoInspectFolder(id, id, "p-owner", "p-editor", false, false, true, true, known(100, 40)))
	}
	s.pages[f.owner] = map[string]connectors.PoolPage{"": {Items: ownerItems}}
	s.pages[f.editor] = map[string]connectors.PoolPage{"": {Items: editorItems}}

	res := f.auto()
	if res.Created != poolAutoMaxVerify || !res.Partial {
		t.Fatalf("expected cap=%d partial=true, got %+v", poolAutoMaxVerify, res)
	}

	// Alias prioritization in aggregatePoolCandidates: 55 owner aliases must not
	// crowd out the distinct collaborator.
	accounts := make([]poolAccount, 0, 56)
	states := make([]poolDiscoverState, 0, 56)
	for range 55 {
		a := poolAccount{}
		a.ID = uuid.New()
		accounts = append(accounts, a)
		states = append(states, poolDiscoverState{
			permID: "p-owner",
			items:  []connectors.PoolFile{suggestFolder("crowded", "Crowded", "p-owner", "Owner", "o@example.com", true, true, true, true)},
		})
	}
	ed := poolAccount{}
	ed.ID = uuid.New()
	accounts = append(accounts, ed)
	states = append(states, poolDiscoverState{
		permID: "p-editor",
		items:  []connectors.PoolFile{suggestFolder("crowded", "Crowded", "p-owner", "Owner", "", false, true, true, true)},
	})
	cands, _ := aggregatePoolCandidates(accounts, states, map[string]bool{})
	if len(cands) != 1 || !cands[0].partial {
		t.Fatalf("expected 1 partial candidate, got %+v", cands)
	}
	if !slices.ContainsFunc(cands[0].accounts, func(a poolAccount) bool { return a.ID == ed.ID }) {
		t.Fatal("owner aliases crowded out the collaborator")
	}

	// Ensure response JSON shape contains no unexpected fields or leaked IDs.
	raw := f.call("POST", "/auto", nil, 200, nil)
	var envelope map[string]any
	if err := json.Unmarshal([]byte(raw), &envelope); err != nil {
		t.Fatal(err)
	}
	data, ok := envelope["data"].(map[string]any)
	if !ok || len(data) != 3 {
		t.Fatalf("unexpected envelope: %s", raw)
	}
}
