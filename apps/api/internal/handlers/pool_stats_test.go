package handlers

import (
	"encoding/json"
	"strings"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

func setupPoolStats(t *testing.T) (*poolFixture, *poolStatsHandler) {
	t.Helper()
	f := setupPools(t)
	stats := &poolStatsHandler{pools: f.h}
	f.api.Get("/:wsId/pools/:poolId/distribution", stats.Distribution)
	return f, stats
}

func (f *poolFixture) distribution(pool uuid.UUID, query string) poolDistribution {
	f.t.Helper()
	var out poolDistribution
	f.call("GET", "/"+pool.String()+"/distribution"+query, nil, 200, &out)
	return out
}

func TestPoolStatsScopeLabel(t *testing.T) {
	cases := []struct {
		name              string
		root, has, fr, pa bool
		want              string
	}{
		{"root unindexed", true, false, false, true, "No indexed files for pool root yet — open Files to scan (subfolders excluded)"},
		{"sub unindexed", false, false, false, true, "No indexed files for current folder yet — open Files to scan (subfolders excluded)"},
		{"root fresh complete", true, true, true, false, "Direct files in pool root (subfolders excluded)"},
		{"sub fresh partial", false, true, true, true, "Direct files in current folder (subfolders excluded); partial — some accounts or entries unavailable"},
		{"root stale", true, true, false, true, "Direct files in pool root from last index — open Files to refresh (subfolders excluded); partial — some accounts or entries unavailable"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := distributionScope(tc.root, tc.has, tc.fr, tc.pa); got != tc.want {
				t.Fatalf("got %q want %q", got, tc.want)
			}
		})
	}
}

func TestPoolStatsDistributionPostgres(t *testing.T) {
	f, _ := setupPoolStats(t)
	pool := f.create(f.editor)
	path := "/" + pool.ID.String() + "/distribution"

	// Before Files has indexed the root: honest empty partial response, no crawling.
	f.drive.lists = 0
	empty := f.distribution(pool.ID, "")
	if empty.Files != 0 || empty.Bytes != 0 || empty.UnknownSizes != 0 || !empty.Partial || !empty.Stale || empty.IndexedAt != nil || empty.FolderID != "root1" || empty.Accounts == nil || len(empty.Accounts) != 0 || !strings.Contains(empty.Scope, "not yet indexed") && !strings.Contains(empty.Scope, "No indexed files") {
		t.Fatalf("unindexed root: %+v", empty)
	}
	if f.drive.lists != 0 {
		t.Fatalf("expected no PoolList crawling, got %d", f.drive.lists)
	}

	// Add a subfolder with a nested file, an unknown-size native file, and an external-owner file.
	both := map[string]string{"editor": "writer"}
	f.drive.files["nested"] = &poolDriveFile{parent: "sub", name: "nested.txt", owner: "owner", size: 99, access: both}
	f.drive.files["ext"] = &poolDriveFile{parent: "root1", name: "ext.txt", owner: "external_user", size: 11, access: map[string]string{"owner": "reader", "editor": "reader"}}
	// Insert a direct child with NULL size (e.g. Google Doc) via Files scan after creating pool.
	f.files(pool.ID, "")
	f.exec(`INSERT INTO storage_pool_files(pool_id,file_id,parent_id,name,mime_type,is_folder,size_bytes,owner_permission_id,owner_name,owner_email)
 VALUES($1,'gdoc','root1','Notes','application/vnd.google-apps.document',false,NULL,'owner','owner','owner@example.invalid')`, pool.ID)
	f.exec(`INSERT INTO storage_pool_access(pool_id,file_id,account_id,can_download) VALUES($1,'gdoc',$2,true),($1,'gdoc',$3,true)`, pool.ID, f.owner, f.editor)

	// Hot path after Files: zero Google PoolList calls, exact distinct direct-child counts by owner.
	f.drive.lists = 0
	dist := f.distribution(pool.ID, "")
	if f.drive.lists != 0 {
		t.Fatalf("expected zero PoolList calls on fresh index, got %d", f.drive.lists)
	}
	// Direct files in root1:
	// - a (owner, 5) visible to both -> counted once
	// - private (owner, 7) visible to owner -> counted once
	// - gdoc (owner, NULL) visible to both -> counted once, unknown_sizes=1
	// - b (editor, 6) visible to both -> counted once
	// - ext (external_user, 11) visible to both -> counted once, account_id=null
	// Excluded: sub (folder), nested (not a direct child)
	if dist.Files != 5 || dist.Bytes != 29 || dist.UnknownSizes != 1 || dist.Partial || dist.Stale || dist.IndexedAt == nil || dist.FolderID != "root1" {
		t.Fatalf("root dist: %+v", dist)
	}
	if !strings.Contains(dist.Scope, "pool root") || !strings.Contains(dist.Scope, "subfolders excluded") {
		t.Fatalf("unexpected scope: %q", dist.Scope)
	}
	if len(dist.Accounts) != 3 {
		t.Fatalf("expected 3 owners, got %+v", dist.Accounts)
	}
	// Sorted by bytes DESC: owner (12), external_user (11), editor (6)
	if dist.Accounts[0].AccountID == nil || *dist.Accounts[0].AccountID != f.owner || dist.Accounts[0].Files != 3 || dist.Accounts[0].Bytes != 12 || dist.Accounts[0].UnknownSizes != 1 {
		t.Fatalf("owner bucket: %+v", dist.Accounts[0])
	}
	if dist.Accounts[1].AccountID != nil || dist.Accounts[1].Name != "external_user" || dist.Accounts[1].Files != 1 || dist.Accounts[1].Bytes != 11 || dist.Accounts[1].UnknownSizes != 0 {
		t.Fatalf("external bucket: %+v", dist.Accounts[1])
	}
	if dist.Accounts[2].AccountID == nil || *dist.Accounts[2].AccountID != f.editor || dist.Accounts[2].Files != 1 || dist.Accounts[2].Bytes != 6 || dist.Accounts[2].UnknownSizes != 0 {
		t.Fatalf("editor bucket: %+v", dist.Accounts[2])
	}

	// Subfolder distribution after Files scans it.
	f.files(pool.ID, "?folder_id=sub")
	f.drive.lists = 0
	subDist := f.distribution(pool.ID, "?folder_id=sub")
	if f.drive.lists != 0 {
		t.Fatalf("expected zero PoolList calls on fresh subfolder index, got %d", f.drive.lists)
	}
	if subDist.Files != 1 || subDist.Bytes != 99 || subDist.UnknownSizes != 0 || subDist.Partial || subDist.FolderID != "sub" || !strings.Contains(subDist.Scope, "current folder") {
		t.Fatalf("sub dist: %+v", subDist)
	}

	// Invalid folder_id and outside folder fail closed.
	f.call("GET", path+"?folder_id=root", nil, 400, nil)
	f.call("GET", path+"?folder_id=outside", nil, 404, nil)
	// Also test bare JSON null safety (accounts is [] not null when empty).
	f.files(pool.ID, "?folder_id=deep")
	raw := f.call("GET", path+"?folder_id=deep", nil, 200, nil)
	var envelope struct {
		Data struct {
			Accounts json.RawMessage `json:"accounts"`
		} `json:"data"`
	}
	if err := json.Unmarshal([]byte(raw), &envelope); err != nil || string(envelope.Data.Accounts) != "[]" {
		t.Fatalf("expected empty JSON array for accounts, got %s err=%v", envelope.Data.Accounts, err)
	}
}

func TestPoolStatsSecurityAndStalePostgres(t *testing.T) {
	f, _ := setupPoolStats(t)
	pool := f.create(f.editor)
	path := "/" + pool.ID.String() + "/distribution"
	f.files(pool.ID, "")
	f.files(pool.ID, "?folder_id=sub")

	// Authorization: outsider, org member, and cross-workspace rejected even when cached.
	f.call("GET", path+"?outsider", nil, 403, nil)
	f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
	f.call("GET", path, nil, 403, nil)
	f.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1", f.org)
	f.callIn(f.other, "GET", path, nil, 404, nil)

	// Non-default root on owner immediately hides owner's private file and clears owner's account_id (no leak).
	f.exec(`UPDATE storage_accounts SET settings='{"root_folder_id":"custom"}' WHERE id=$1`, f.owner)
	rootDist := f.distribution(pool.ID, "")
	if rootDist.Files != 2 || rootDist.Bytes != 11 || !rootDist.Partial {
		t.Fatalf("after owner root change (expected a+b only): %+v", rootDist)
	}
	for _, a := range rootDist.Accounts {
		if a.AccountID != nil && *a.AccountID == f.owner {
			t.Fatalf("leaked non-default-root owner account_id: %+v", rootDist.Accounts)
		}
	}
	f.exec(`UPDATE storage_accounts SET settings='{}' WHERE id=$1`, f.owner)

	// Soft-deleted owner also hides private file and marks partial.
	f.exec(`UPDATE storage_accounts SET deleted_at=now() WHERE id=$1`, f.owner)
	delDist := f.distribution(pool.ID, "")
	if delDist.Files != 2 || delDist.Bytes != 11 || !delDist.Partial {
		t.Fatalf("after owner delete: %+v", delDist)
	}
	f.exec(`UPDATE storage_accounts SET deleted_at=NULL WHERE id=$1`, f.owner)

	// Stale folder index (>60s) on root reports stale=true, partial=true, honest scope.
	f.exec(`UPDATE storage_pool_folders SET scanned_at=clock_timestamp()-interval '2 minutes' WHERE pool_id=$1 AND folder_id='root1'`, pool.ID)
	staleRoot := f.distribution(pool.ID, "")
	if !staleRoot.Stale || !staleRoot.Partial || !strings.Contains(staleRoot.Scope, "last index") {
		t.Fatalf("stale root: %+v", staleRoot)
	}

	// Stale subfolder moved out of the pool fails closed with 404 via live path check.
	f.exec(`UPDATE storage_pool_folders SET scanned_at=clock_timestamp()-interval '2 minutes' WHERE pool_id=$1 AND folder_id='sub'`, pool.ID)
	f.drive.files["sub"].parent = "outside"
	f.call("GET", path+"?folder_id=sub", nil, 404, nil)
	f.drive.files["sub"].parent = "root1"

	// Stale member checked_at triggers live verify; revoked editor drops access immediately.
	f.exec(`UPDATE storage_pool_folders SET scanned_at=clock_timestamp() WHERE pool_id=$1 AND folder_id='root1'`, pool.ID)
	f.exec(`UPDATE storage_pool_members SET checked_at=clock_timestamp()-interval '2 minutes' WHERE pool_id=$1`, pool.ID)
	f.drive.files["root1"].access = nil
	afterRevoke := f.distribution(pool.ID, "")
	// Owner still sees a(5), b(6, owned by revoked editor -> account_id=null), private(7) = 3 files, 18 bytes.
	if !afterRevoke.Partial || afterRevoke.Files != 3 || afterRevoke.Bytes != 18 {
		t.Fatalf("after revoke: %+v", afterRevoke)
	}
	for _, a := range afterRevoke.Accounts {
		if a.AccountID != nil && *a.AccountID == f.editor {
			t.Fatalf("leaked revoked editor account_id: %+v", afterRevoke.Accounts)
		}
	}

	// Demotion during live verify returns 403 and leaks no metadata.
	f.exec(`UPDATE storage_pool_members SET checked_at=clock_timestamp()-interval '2 minutes' WHERE pool_id=$1`, pool.ID)
	demoted := false
	f.drive.hook = func(account uuid.UUID, _ string) {
		f.drive.mu.Lock()
		defer f.drive.mu.Unlock()
		if account == f.owner && !demoted {
			demoted = true
			f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
		}
	}
	f.call("GET", path, nil, 403, nil)
	f.drive.hook = nil
	f.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1", f.org)

	// All members unavailable returns 0 files, partial=true, empty accounts (no leak).
	f.exec(`UPDATE storage_pool_members SET checked_at=clock_timestamp()-interval '2 minutes' WHERE pool_id=$1`, pool.ID)
	f.drive.users[f.owner].err = connectors.ErrPoolUnavailable
	f.drive.users[f.editor].err = connectors.ErrPoolUnavailable
	down := f.distribution(pool.ID, "")
	if down.Files != 0 || down.Bytes != 0 || !down.Partial || len(down.Accounts) != 0 {
		t.Fatalf("all unavailable: %+v", down)
	}
}
