package handlers

import (
	"context"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/middlewares"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type autoScript struct {
	mu           sync.Mutex
	pages        map[uuid.UUID]map[string]connectors.PoolPage
	discErrs     map[uuid.UUID]error
	inspects     map[uuid.UUID]map[string]connectors.PoolFolder
	inspectErrs  map[uuid.UUID]map[string]error
	inspectHook  func(account uuid.UUID, folder string)
	inspectCalls []string
	listCalls    atomic.Int64
	discCalls    atomic.Int64
}

type autoSource struct {
	s  *autoScript
	id uuid.UUID
}

func (src autoSource) PoolDiscover(_ context.Context, token string) (connectors.PoolPage, error) {
	src.s.discCalls.Add(1)
	src.s.mu.Lock()
	defer src.s.mu.Unlock()
	if err := src.s.discErrs[src.id]; err != nil {
		return connectors.PoolPage{}, err
	}
	return src.s.pages[src.id][token], nil
}

func (src autoSource) PoolInspect(_ context.Context, folder string) (connectors.PoolFolder, error) {
	if src.s.inspectHook != nil {
		src.s.inspectHook(src.id, folder)
	}
	src.s.mu.Lock()
	defer src.s.mu.Unlock()
	src.s.inspectCalls = append(src.s.inspectCalls, src.id.String()+":"+folder)
	if err := src.s.inspectErrs[src.id][folder]; err != nil {
		return connectors.PoolFolder{}, err
	}
	f, ok := src.s.inspects[src.id][folder]
	if !ok {
		return connectors.PoolFolder{}, connectors.ErrMissing
	}
	return f, nil
}

func (src autoSource) PoolList(context.Context, string, string) (connectors.PoolPage, error) {
	src.s.listCalls.Add(1)
	return connectors.PoolPage{}, connectors.ErrNotSupported
}

func autoInspectFolder(id, name, ownerPerm, selfPerm string, owned, inMyDrive, canList, canAdd bool, q connectors.PoolQuota) connectors.PoolFolder {
	return connectors.PoolFolder{
		PoolFile: connectors.PoolFile{
			ID:              id,
			Name:            name,
			MimeType:        "application/vnd.google-apps.folder",
			Folder:          true,
			OwnedByMe:       owned,
			Shared:          true,
			Owner:           connectors.PoolIdentity{PermissionID: ownerPerm, Name: ownerPerm, Email: ownerPerm + "@example.invalid"},
			CanListChildren: canList,
			CanAddChildren:  canAdd,
		},
		InMyDrive: inMyDrive,
		Account:   connectors.PoolIdentity{PermissionID: selfPerm, Email: selfPerm + "@example.invalid"},
		Quota:     q,
	}
}

func setupAuto(t *testing.T) (*poolFixture, *autoScript) {
	t.Helper()
	f := setupPools(t)
	// Register tab-auto routes ahead of /:poolId (matching cmd/api/pool_auto.go).
	autoApp := fiber.New(fiber.Config{ErrorHandler: middlewares.ErrorHandler(f.app.Logger)})
	autoApp.Use(func(c fiber.Ctx) error {
		uid := f.uid
		if c.Get("X-Outsider") != "" {
			uid = uuid.New()
		}
		lib.ContextSetUID(c, uid)
		return c.Next()
	})
	const p = "/:wsId/pools"
	autoApp.Post(p+"/auto", f.h.Auto)
	autoApp.Get(p+"/disabled", f.h.Disabled)
	autoApp.Get(p, f.h.List)
	autoApp.Post(p, f.h.Create)
	autoApp.Get(p+"/suggestions", f.h.Suggestions)
	autoApp.Get(p+"/history", f.h.History)
	autoApp.Get(p+"/:poolId", f.h.Get)
	autoApp.Patch(p+"/:poolId", f.h.Update)
	autoApp.Delete(p+"/:poolId", f.h.Delete)
	f.api = autoApp

	s := &autoScript{
		pages:       map[uuid.UUID]map[string]connectors.PoolPage{},
		discErrs:    map[uuid.UUID]error{},
		inspects:    map[uuid.UUID]map[string]connectors.PoolFolder{},
		inspectErrs: map[uuid.UUID]map[string]error{},
	}
	f.h.source = func(_ context.Context, a accountWithProvider) (connectors.GooglePoolSource, error) {
		return autoSource{s: s, id: a.ID}, nil
	}
	return f, s
}

func (s *autoScript) setInspect(account uuid.UUID, folder string, info connectors.PoolFolder) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.inspects[account] == nil {
		s.inspects[account] = map[string]connectors.PoolFolder{}
	}
	s.inspects[account][folder] = info
}

func (s *autoScript) setInspectErr(account uuid.UUID, folder string, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.inspectErrs[account] == nil {
		s.inspectErrs[account] = map[string]error{}
	}
	s.inspectErrs[account][folder] = err
}

func (s *autoScript) resetCalls() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.inspectCalls = nil
	s.listCalls.Store(0)
	s.discCalls.Store(0)
}

func (f *poolFixture) auto() poolAutoResult {
	f.t.Helper()
	var res poolAutoResult
	f.call("POST", "/auto", nil, 200, &res)
	return res
}

func (f *poolFixture) disabled() []poolDisabledView {
	f.t.Helper()
	var list []poolDisabledView
	f.call("GET", "/disabled", nil, 200, &list)
	return list
}

func (f *poolFixture) listPools() []poolView {
	f.t.Helper()
	var list []poolView
	f.call("GET", "", nil, 200, &list)
	return list
}

func TestPoolAutoDiscoverCreateAndPreserveManualPostgres(t *testing.T) {
	f, s := setupAuto(t)
	customRoot := f.account(f.ws, "custom", known(100, 50))
	f.exec(`UPDATE storage_accounts SET settings='{"root_folder_id":"custom99"}' WHERE id=$1`, customRoot)
	foreign := f.account(f.other, "foreign", known(100, 50))

	// Existing manual pool must remain untouched (including custom name & members).
	manualID := uuid.New()
	f.exec(`INSERT INTO storage_pools(id,workspace_id,name,folder_id,folder_name) VALUES($1,$2,'Manual Name','manual1','Manual Folder')`, manualID, f.ws)
	f.exec(`INSERT INTO storage_pool_members(pool_id,account_id,role,permission_id,status,checked_at) VALUES($1,$2,'owner','p-owner','ok',now())`, manualID, f.owner)
	var beforeUpdated time.Time
	if err := f.db.QueryRow(`SELECT updated_at FROM storage_pools WHERE id=$1`, manualID).Scan(&beforeUpdated); err != nil {
		t.Fatal(err)
	}

	s.pages[f.owner] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{
			suggestFolder("team1", "Team One", "p-owner", "Owner", "o@example.com", true, true, true, true),
			suggestFolder("manual1", "Manual Folder", "p-owner", "Owner", "o@example.com", true, true, true, true),
		}},
	}
	s.pages[f.editor] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{
			suggestFolder("team1", "Team One", "p-owner", "Owner", "", false, true, true, true),
			suggestFolder("manual1", "Manual Folder", "p-owner", "Owner", "", false, true, true, true),
		}},
	}
	// Alias of editor also observes team1 -> must collapse cleanly to 1 member.
	s.pages[f.alias] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{
			suggestFolder("team1", "Team One", "p-owner", "Owner", "", false, true, true, true),
		}},
	}
	// customRoot, foreign, and solo do NOT observe team1 and must never be inspected.
	s.setInspect(f.owner, "team1", autoInspectFolder("team1", "Team One", "p-owner", "p-owner", true, true, true, true, known(100, 40)))
	s.setInspect(f.editor, "team1", autoInspectFolder("team1", "Team One", "p-owner", "p-editor", false, false, true, true, known(200, 90)))
	s.setInspect(f.alias, "team1", autoInspectFolder("team1", "Team One", "p-owner", "p-editor", false, false, true, true, known(200, 90)))

	res := f.auto()
	if res.Created != 1 || res.Partial || res.Skipped != 0 {
		t.Fatalf("unexpected auto result: %+v", res)
	}
	// Must never call PoolList or inspect non-observed accounts.
	if s.listCalls.Load() != 0 {
		t.Fatalf("auto must never call PoolList, got %d", s.listCalls.Load())
	}
	for _, call := range s.inspectCalls {
		if strings.HasPrefix(call, f.solo.String()) || strings.HasPrefix(call, customRoot.String()) || strings.HasPrefix(call, foreign.String()) {
			t.Fatalf("inspected non-observed account: %s", call)
		}
		if strings.HasSuffix(call, ":manual1") {
			t.Fatalf("inspected already-existing pool: %s", call)
		}
	}

	pools := f.listPools()
	if len(pools) != 2 {
		t.Fatalf("expected 2 pools, got %+v", pools)
	}
	var manual, auto poolView
	for _, p := range pools {
		if p.ID == manualID {
			manual = p
		} else {
			auto = p
		}
	}
	if manual.Name != "Manual Name" || len(manual.Members) != 1 || !manual.UpdatedAt.Equal(beforeUpdated) {
		t.Fatalf("manual pool was modified: %+v", manual)
	}
	if auto.FolderID != "team1" || auto.Name != "Team One" || len(auto.Members) != 2 || auto.OwnerAccountID != f.owner {
		t.Fatalf("auto pool wrong: %+v", auto)
	}

	// History records created + 2 member_added events.
	var actions []string
	rows, err := f.db.Query(`SELECT action FROM storage_pool_history WHERE pool_id=$1 ORDER BY id`, auto.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var a string
		if err := rows.Scan(&a); err != nil {
			t.Fatal(err)
		}
		actions = append(actions, a)
	}
	if got := strings.Join(actions, ","); got != "created,member_added,member_added" {
		t.Fatalf("unexpected history: %s", got)
	}

	// Second call is a clean no-op with zero PoolInspect calls.
	s.resetCalls()
	res2 := f.auto()
	if res2.Created != 0 || res2.Partial || res2.Skipped != 0 || len(s.inspectCalls) != 0 {
		t.Fatalf("second auto should be no-op: %+v inspects=%v", res2, s.inspectCalls)
	}

	// Other workspace does not see these pools.
	var otherPools []poolView
	f.callIn(f.other, "GET", "", nil, 200, &otherPools)
	if len(otherPools) != 0 {
		t.Fatalf("cross-workspace leak: %+v", otherPools)
	}

	// Fewer than 2 eligible accounts skips Google entirely.
	f.exec("UPDATE storage_accounts SET deleted_at=now() WHERE id IN ($1,$2,$3,$4)", f.editor, f.alias, f.solo, customRoot)
	s.resetCalls()
	res3 := f.auto()
	if res3.Created != 0 || res3.Partial || res3.Skipped != 0 || s.discCalls.Load() != 0 {
		t.Fatalf("expected skip with <2 accounts: %+v disc=%d", res3, s.discCalls.Load())
	}
}

func TestPoolAutoConcurrentNoDuplicatesPostgres(t *testing.T) {
	f, s := setupAuto(t)
	s.pages[f.owner] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{suggestFolder("conc1", "Concurrent", "p-owner", "Owner", "o@example.com", true, true, true, true)}},
	}
	s.pages[f.editor] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{suggestFolder("conc1", "Concurrent", "p-owner", "Owner", "", false, true, true, true)}},
	}
	s.setInspect(f.owner, "conc1", autoInspectFolder("conc1", "Concurrent", "p-owner", "p-owner", true, true, true, true, known(100, 40)))
	s.setInspect(f.editor, "conc1", autoInspectFolder("conc1", "Concurrent", "p-owner", "p-editor", false, false, true, true, known(100, 40)))

	// Hold both callers at PoolInspect so they collide on transaction commit.
	var arrived atomic.Int32
	gate := make(chan struct{})
	s.inspectHook = func(account uuid.UUID, folder string) {
		if account == f.owner && folder == "conc1" {
			if arrived.Add(1) == 2 {
				close(gate)
			}
			select {
			case <-gate:
			case <-time.After(3 * time.Second):
			}
		}
	}

	var wg sync.WaitGroup
	results := make([]poolAutoResult, 2)
	for i := range 2 {
		wg.Go(func() {
			results[i] = f.auto()
		})
	}
	wg.Wait()

	totalCreated := results[0].Created + results[1].Created
	totalSkipped := results[0].Skipped + results[1].Skipped
	if totalCreated != 1 || totalSkipped != 1 {
		t.Fatalf("expected exactly 1 created and 1 skipped across concurrent scans, got %+v", results)
	}
	var count, histCreated int
	if err := f.db.QueryRow(`SELECT count(*) FROM storage_pools WHERE workspace_id=$1 AND folder_id='conc1'`, f.ws).Scan(&count); err != nil || count != 1 {
		t.Fatalf("expected 1 pool row, got %d err=%v", count, err)
	}
	if err := f.db.QueryRow(`SELECT count(*) FROM storage_pool_history WHERE workspace_id=$1 AND action='created'`, f.ws).Scan(&histCreated); err != nil || histCreated != 1 {
		t.Fatalf("expected 1 created history row, got %d err=%v", histCreated, err)
	}
}

func TestPoolAutoDisableRaceAndManualReenablePostgres(t *testing.T) {
	f, s := setupAuto(t)
	s.pages[f.owner] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{suggestFolder("sup1", "Suppressed", "p-owner", "Owner", "o@example.com", true, true, true, true)}},
	}
	s.pages[f.editor] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{suggestFolder("sup1", "Suppressed", "p-owner", "Owner", "", false, true, true, true)}},
	}
	s.setInspect(f.owner, "sup1", autoInspectFolder("sup1", "Suppressed", "p-owner", "p-owner", true, true, true, true, known(100, 40)))
	s.setInspect(f.editor, "sup1", autoInspectFolder("sup1", "Suppressed", "p-owner", "p-editor", false, false, true, true, known(100, 40)))
	s.setInspect(f.alias, "sup1", autoInspectFolder("sup1", "Suppressed", "p-owner", "p-editor", false, false, true, true, known(100, 40)))

	// Initially no disabled pools.
	if d := f.disabled(); len(d) != 0 {
		t.Fatalf("expected empty disabled list, got %+v", d)
	}

	// Auto-create pool, rename it, verify active upload blocks DELETE without suppressing.
	if res := f.auto(); res.Created != 1 {
		t.Fatalf("expected created=1, got %+v", res)
	}
	pool := f.listPools()[0]
	f.call("PATCH", "/"+pool.ID.String(), fiber.Map{"name": "Team Suppressed"}, 200, &pool)
	f.exec(`INSERT INTO storage_pool_uploads(pool_id,user_id,idempotency_key,request_hash,folder_id,name,size,mime_type) VALUES($1,$2,$2,'x','sup1','n',1,'t')`, pool.ID, f.uid)
	f.call("DELETE", "/"+pool.ID.String(), nil, 409, nil)
	if d := f.disabled(); len(d) != 0 {
		t.Fatalf("failed DELETE must not suppress pool: %+v", d)
	}
	f.exec(`DELETE FROM storage_pool_uploads WHERE pool_id=$1`, pool.ID)

	// Successful DELETE suppresses pool and exposes it in GET /disabled.
	f.call("DELETE", "/"+pool.ID.String(), nil, 200, nil)
	d := f.disabled()
	if len(d) != 1 || d[0].FolderID != "sup1" || d[0].Name != "Team Suppressed" {
		t.Fatalf("unexpected disabled list: %+v", d)
	}
	// Disabled list is workspace-scoped.
	var otherDisabled []poolDisabledView
	f.callIn(f.other, "GET", "/disabled", nil, 200, &otherDisabled)
	if len(otherDisabled) != 0 {
		t.Fatalf("cross-workspace disabled leak: %+v", otherDisabled)
	}

	// Subsequent auto scan skips suppressed folder without calling PoolInspect.
	s.resetCalls()
	res := f.auto()
	if res.Created != 0 || res.Skipped != 1 || res.Partial || len(s.inspectCalls) != 0 {
		t.Fatalf("auto recreated or inspected disabled pool: %+v inspects=%v", res, s.inspectCalls)
	}
	if len(f.listPools()) != 0 {
		t.Fatal("disabled pool was recreated")
	}

	// Failed manual create (alias conflict 409) keeps suppression intact.
	f.call("POST", "", fiber.Map{
		"name":               "Reenabled",
		"folder":             "sup1",
		"owner_account_id":   f.owner,
		"member_account_ids": []uuid.UUID{f.editor, f.alias},
	}, 409, nil)
	if d := f.disabled(); len(d) != 1 {
		t.Fatalf("failed manual create dropped suppression: %+v", d)
	}

	// Successful manual create re-enables pool and clears suppression row.
	var reenabled poolView
	f.call("POST", "", fiber.Map{
		"name":               "Reenabled",
		"folder":             "sup1",
		"owner_account_id":   f.owner,
		"member_account_ids": []uuid.UUID{f.editor},
	}, 201, &reenabled)
	if reenabled.FolderID != "sup1" || reenabled.Name != "Reenabled" {
		t.Fatalf("unexpected reenabled pool: %+v", reenabled)
	}
	if d := f.disabled(); len(d) != 0 {
		t.Fatalf("manual create should clear suppression: %+v", d)
	}

	// Re-deleting re-suppresses with the new name.
	f.call("DELETE", "/"+reenabled.ID.String(), nil, 200, nil)
	if d := f.disabled(); len(d) != 1 || d[0].Name != "Reenabled" {
		t.Fatalf("expected re-suppression with updated name: %+v", d)
	}

	// Race: DELETE runs while auto is inside PoolInspect -> auto must NOT recreate.
	s.pages[f.owner] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{suggestFolder("race1", "Race", "p-owner", "Owner", "o@example.com", true, true, true, true)}},
	}
	s.pages[f.editor] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{suggestFolder("race1", "Race", "p-owner", "Owner", "", false, true, true, true)}},
	}
	s.setInspect(f.owner, "race1", autoInspectFolder("race1", "Race", "p-owner", "p-owner", true, true, true, true, known(100, 40)))
	s.setInspect(f.editor, "race1", autoInspectFolder("race1", "Race", "p-owner", "p-editor", false, false, true, true, known(100, 40)))
	var once sync.Once
	s.inspectHook = func(account uuid.UUID, folder string) {
		if account == f.owner && folder == "race1" {
			once.Do(func() {
				f.exec(`INSERT INTO storage_pool_disabled(workspace_id,folder_id,name,disabled_by) VALUES($1,'race1','Race',$2)`, f.ws, f.uid)
			})
		}
	}
	raceRes := f.auto()
	if raceRes.Created != 0 || raceRes.Skipped != 1 {
		t.Fatalf("expected race1 suppressed and skipped: %+v", raceRes)
	}
	var raceCount int
	if err := f.db.QueryRow(`SELECT count(*) FROM storage_pools WHERE workspace_id=$1 AND folder_id='race1'`, f.ws).Scan(&raceCount); err != nil || raceCount != 0 {
		t.Fatalf("suppressed pool created under race: count=%d err=%v", raceCount, err)
	}
	s.inspectHook = nil

	// Race: manual Create completes during auto's PoolInspect -> manual pool preserved.
	var manualOnce sync.Once
	var manualRaceID uuid.UUID
	s.pages[f.owner] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{suggestFolder("mrev", "ManualWins", "p-owner", "Owner", "o@example.com", true, true, true, true)}},
	}
	s.pages[f.editor] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{suggestFolder("mrev", "ManualWins", "p-owner", "Owner", "", false, true, true, true)}},
	}
	s.setInspect(f.owner, "mrev", autoInspectFolder("mrev", "ManualWins", "p-owner", "p-owner", true, true, true, true, known(100, 40)))
	s.setInspect(f.editor, "mrev", autoInspectFolder("mrev", "ManualWins", "p-owner", "p-editor", false, false, true, true, known(100, 40)))
	s.inspectHook = func(account uuid.UUID, folder string) {
		if account == f.owner && folder == "mrev" {
			manualOnce.Do(func() {
				manualRaceID = uuid.New()
				f.exec(`INSERT INTO storage_pools(id,workspace_id,name,folder_id,folder_name) VALUES($1,$2,'Chosen By Admin','mrev','ManualWins')`, manualRaceID, f.ws)
			})
		}
	}
	mRes := f.auto()
	if mRes.Created != 0 {
		t.Fatalf("auto should not duplicate manual pool created during race: %+v", mRes)
	}
	var gotName string
	if err := f.db.QueryRow(`SELECT name FROM storage_pools WHERE id=$1`, manualRaceID).Scan(&gotName); err != nil || gotName != "Chosen By Admin" {
		t.Fatalf("manual pool lost or overwritten: %q err=%v", gotName, err)
	}
}

