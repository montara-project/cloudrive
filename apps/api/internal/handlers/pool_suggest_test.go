package handlers

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

type suggestScript struct {
	mu        sync.Mutex
	pages     map[uuid.UUID]map[string]connectors.PoolPage
	errs      map[uuid.UUID]map[string]error
	hook      func(account uuid.UUID)
	discovers atomic.Int64
	inspects  atomic.Int64
	lists     atomic.Int64
}

type suggestSource struct {
	s  *suggestScript
	id uuid.UUID
}

func (src suggestSource) PoolInspect(context.Context, string) (connectors.PoolFolder, error) {
	src.s.inspects.Add(1)
	return connectors.PoolFolder{}, connectors.ErrNotSupported
}

func (src suggestSource) PoolList(context.Context, string, string) (connectors.PoolPage, error) {
	src.s.lists.Add(1)
	return connectors.PoolPage{}, connectors.ErrNotSupported
}

func (src suggestSource) PoolDiscover(_ context.Context, token string) (connectors.PoolPage, error) {
	src.s.discovers.Add(1)
	if src.s.hook != nil {
		src.s.hook(src.id)
	}
	src.s.mu.Lock()
	defer src.s.mu.Unlock()
	if err := src.s.errs[src.id][token]; err != nil {
		return connectors.PoolPage{}, err
	}
	return src.s.pages[src.id][token], nil
}

func suggestFolder(id, name, ownerPerm, ownerName, ownerEmail string, owned, shared, canList, canAdd bool) connectors.PoolFile {
	return connectors.PoolFile{
		ID:              id,
		Name:            name,
		MimeType:        "application/vnd.google-apps.folder",
		Folder:          true,
		OwnedByMe:       owned,
		Shared:          shared,
		Owner:           connectors.PoolIdentity{PermissionID: ownerPerm, Name: ownerName, Email: ownerEmail},
		CanListChildren: canList,
		CanAddChildren:  canAdd,
	}
}

type suggestResponse struct {
	Data     []poolSuggestion `json:"data"`
	Metadata struct {
		Total           int                     `json:"total"`
		Partial         bool                    `json:"partial"`
		Truncated       bool                    `json:"truncated"`
		ScannedAccounts int                     `json:"scanned_accounts"`
		TotalAccounts   int                     `json:"total_accounts"`
		FailedAccounts  int                     `json:"failed_accounts"`
		PartialAccounts int                     `json:"partial_accounts"`
		Accounts        []poolSuggestionAccount `json:"accounts"`
	} `json:"metadata"`
}

func setupSuggest(t *testing.T) (*poolFixture, *suggestScript) {
	t.Helper()
	f := setupPools(t)
	s := &suggestScript{
		pages: map[uuid.UUID]map[string]connectors.PoolPage{},
		errs:  map[uuid.UUID]map[string]error{},
	}
	f.h.source = func(_ context.Context, a accountWithProvider) (connectors.GooglePoolSource, error) {
		return suggestSource{s: s, id: a.ID}, nil
	}
	return f, s
}

func (f *poolFixture) setEmail(id uuid.UUID, email string) {
	f.exec("UPDATE storage_accounts SET account_email=$2 WHERE id=$1", id, email)
}

func (f *poolFixture) suggest(query string) (suggestResponse, string) {
	f.t.Helper()
	raw := f.call("GET", "/suggestions"+query, nil, 200, nil)
	var out suggestResponse
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		f.t.Fatal(err, raw)
	}
	return out, raw
}

func TestPoolSuggestionsAggregateAndFilterPostgres(t *testing.T) {
	f, s := setupSuggest(t)
	editor2 := f.account(f.ws, "editor2", known(100, 50))
	viewer := f.account(f.ws, "viewer", known(100, 50))
	missingCap := f.account(f.ws, "nocap", known(100, 50))
	ownerAlias := f.account(f.ws, "owner", known(100, 50))
	editorAlias := f.account(f.ws, "editor", known(100, 50))
	customRoot := f.account(f.ws, "custom", known(100, 50))
	foreign := f.account(f.other, "foreign", known(100, 50))

	f.exec(`UPDATE storage_accounts SET settings='{"root_folder_id":"custom123"}' WHERE id=$1`, customRoot)
	f.setEmail(f.owner, "Owner@Example.com")
	f.setEmail(ownerAlias, "owner@example.com")
	f.setEmail(f.editor, "Editor@Example.com")
	f.setEmail(editorAlias, "editor@example.com")
	f.setEmail(editor2, "editor2@example.com")

	// Existing pool must be excluded.
	f.exec(`INSERT INTO storage_pools(workspace_id,name,folder_id,folder_name) VALUES($1,'Existing','existing1','Existing')`, f.ws)

	s.pages[f.owner] = map[string]connectors.PoolPage{
		"": {
			Items: []connectors.PoolFile{
				suggestFolder("same-a", "Shared", "p-owner", "Owner Name", "owner@example.com", true, true, true, true),
				suggestFolder("same-a", "Shared", "p-owner", "Owner Name", "owner@example.com", true, true, true, true), // duplicate on same page
				suggestFolder("same-b", "Shared", "p-owner", "Owner Name", "", true, true, true, true),
				suggestFolder("existing1", "Existing", "p-owner", "Owner Name", "owner@example.com", true, true, true, true),
				suggestFolder("private1", "Private", "p-owner", "Owner Name", "owner@example.com", true, false, true, true),
				suggestFolder("owner-only-alias", "AliasOnly", "p-owner", "Owner Name", "owner@example.com", true, true, true, true),
				suggestFolder("viewer-only", "ViewerOnly", "p-owner", "Owner Name", "owner@example.com", true, true, true, true),
				suggestFolder("owner-nocap", "NoCapOwner", "p-owner", "Owner Name", "owner@example.com", true, true, false, true),
			},
			Next: "p2",
		},
		"p2": {
			Items: []connectors.PoolFile{
				// Repeated across Google pages.
				suggestFolder("same-a", "Shared", "p-owner", "Owner Name", "owner@example.com", true, true, true, true),
			},
		},
	}
	s.pages[ownerAlias] = map[string]connectors.PoolPage{
		"": {
			Items: []connectors.PoolFile{
				// Same permissionId as owner: must NOT count as a collaborator.
				suggestFolder("owner-only-alias", "AliasOnly", "p-owner", "Owner Name", "owner@example.com", false, true, true, true),
				suggestFolder("same-a", "Shared", "p-owner", "Owner Name", "owner@example.com", true, true, true, true),
			},
		},
	}
	s.pages[f.editor] = map[string]connectors.PoolPage{
		"": {
			Items: []connectors.PoolFile{
				suggestFolder("same-a", "Shared", "p-owner", "Owner Name", "", false, true, true, true),
				suggestFolder("same-b", "Shared", "p-owner", "Owner Name", "owner@example.com", false, true, true, true),
				suggestFolder("existing1", "Existing", "p-owner", "Owner Name", "", false, true, true, true),
				suggestFolder("no-owner-here", "Orphan", "p-outside", "Outside", "", false, true, true, true),
				suggestFolder("owner-nocap", "NoCapOwner", "p-owner", "Owner Name", "", false, true, true, true),
				// Editor also owns an unrelated folder -> reveals permID "p-editor".
				suggestFolder("ed-own", "EdOwn", "p-editor", "Ed", "editor@example.com", true, true, true, true),
			},
		},
	}
	s.pages[editorAlias] = map[string]connectors.PoolPage{
		"": {
			Items: []connectors.PoolFile{
				suggestFolder("same-a", "Shared", "p-owner", "Owner Name", "", false, true, true, true),
				suggestFolder("same-b", "Shared", "p-owner", "Owner Name", "", false, true, true, true),
				// Alias of editor (different account_email case/same permID).
				suggestFolder("ed-own", "EdOwn", "p-editor", "Ed", "editor@example.com", true, true, true, true),
			},
		},
	}
	s.pages[editor2] = map[string]connectors.PoolPage{
		"": {
			Items: []connectors.PoolFile{
				suggestFolder("same-a", "Shared", "p-owner", "Owner Name", "", false, true, true, true),
			},
		},
	}
	s.pages[viewer] = map[string]connectors.PoolPage{
		"": {
			Items: []connectors.PoolFile{
				suggestFolder("same-a", "Shared", "p-owner", "Owner Name", "", false, true, true, false),
				suggestFolder("viewer-only", "ViewerOnly", "p-owner", "Owner Name", "", false, true, true, false),
			},
		},
	}
	s.pages[missingCap] = map[string]connectors.PoolPage{
		"": {
			Items: []connectors.PoolFile{
				suggestFolder("same-a", "Shared", "p-owner", "Owner Name", "", false, true, false, false),
				suggestFolder("viewer-only", "ViewerOnly", "p-owner", "Owner Name", "", false, true, false, true),
			},
		},
	}
	s.pages[customRoot] = map[string]connectors.PoolPage{
		"": {
			Items: []connectors.PoolFile{
				suggestFolder("same-a", "Shared", "p-owner", "Owner Name", "", false, true, true, true),
			},
		},
	}
	s.pages[foreign] = map[string]connectors.PoolPage{
		"": {
			Items: []connectors.PoolFile{
				suggestFolder("same-a", "Shared", "p-owner", "Owner Name", "", false, true, true, true),
			},
		},
	}

	resp, raw := f.suggest("")
	if resp.Metadata.Partial || resp.Metadata.FailedAccounts != 0 || resp.Metadata.Total != 2 {
		t.Fatalf("unexpected meta: %+v raw=%s", resp.Metadata, raw)
	}
	if len(resp.Data) != 2 || resp.Data[0].FolderID != "same-a" || resp.Data[1].FolderID != "same-b" {
		t.Fatalf("expected same-a and same-b distinct: %+v", resp.Data)
	}
	a, b := resp.Data[0], resp.Data[1]
	// same-a: owner (1, alias deduped) + editor (1, alias deduped) + editor2 (1) = 3.
	if a.OwnerAccountCount != 1 || a.MemberAccountCount != 2 || a.EligibleAccountCount != 3 {
		t.Fatalf("same-a counts wrong: %+v", a)
	}
	// same-b: owner (1) + editor (1, alias deduped) = 2; email merged from collaborator view.
	if b.OwnerAccountCount != 1 || b.MemberAccountCount != 1 || b.EligibleAccountCount != 2 || b.Owner == nil || b.Owner.Email != "owner@example.com" {
		t.Fatalf("same-b wrong: %+v", b)
	}
	// Must never leak Google permission IDs or custom root account IDs.
	for _, secret := range []string{"p-owner", "p-editor", "p-outside", "permission_id", customRoot.String(), foreign.String()} {
		if strings.Contains(raw, secret) {
			t.Fatalf("leaked sensitive identifier %q in %s", secret, raw)
		}
	}
	// Must never call PoolInspect or PoolList.
	if s.inspects.Load() != 0 || s.lists.Load() != 0 {
		t.Fatalf("unexpected inspect=%d list=%d", s.inspects.Load(), s.lists.Load())
	}

	// Other workspace does not see these suggestions.
	var other suggestResponse
	if err := json.Unmarshal([]byte(f.callIn(f.other, "GET", "/suggestions", nil, 200, nil)), &other); err != nil {
		t.Fatal(err)
	}
	if other.Metadata.Total != 0 || len(other.Data) != 0 {
		t.Fatalf("cross-workspace leak: %+v", other)
	}
}

func TestPoolSuggestionsManyAccountsFairSchedulingAndCapPostgres(t *testing.T) {
	f, s := setupSuggest(t)
	// Create 60 additional accounts (>50) so nothing after 50 is excluded.
	extra := make([]uuid.UUID, 60)
	for i := range extra {
		extra[i] = f.account(f.ws, fmt.Sprintf("u-%02d", i), known(100, 50))
	}
	last := extra[len(extra)-1]
	// Owner has a multi-page listing; last account (>50) shares a folder on page 1.
	s.pages[f.owner] = map[string]connectors.PoolPage{
		"": {
			Items: []connectors.PoolFile{
				suggestFolder("late-match", "LateMatch", "p-o", "Owner", "o@example.com", true, true, true, true),
			},
			Next: "p2",
		},
		"p2": {
			Items: []connectors.PoolFile{
				suggestFolder("owner-p2", "OwnerP2", "p-o", "Owner", "o@example.com", true, true, true, true),
			},
		},
	}
	s.pages[last] = map[string]connectors.PoolPage{
		"": {
			Items: []connectors.PoolFile{
				suggestFolder("late-match", "LateMatch", "p-o", "Owner", "", false, true, true, true),
			},
		},
	}
	// Verify owner page 2 does not run until all accounts finish page 1.
	var mu sync.Mutex
	var events []string
	var active atomic.Int64
	var maxActive atomic.Int64
	f.h.source = func(_ context.Context, a accountWithProvider) (connectors.GooglePoolSource, error) {
		return fairSource{s: s, id: a.ID, owner: f.owner, mu: &mu, events: &events, active: &active, maxActive: &maxActive}, nil
	}
	resp, _ := f.suggest("")
	if resp.Metadata.TotalAccounts != 64 || resp.Metadata.ScannedAccounts != 64 || resp.Metadata.Partial {
		t.Fatalf("expected all 64 accounts scanned cleanly: %+v", resp.Metadata)
	}
	if len(resp.Data) != 1 || resp.Data[0].FolderID != "late-match" {
		t.Fatalf("account after 50 should be included: %+v", resp.Data)
	}
	if maxActive.Load() > 8 {
		t.Fatalf("exceeded bounded concurrency 8: %d", maxActive.Load())
	}
	p2Idx := -1
	for i, ev := range events {
		if ev == "owner:p2" {
			p2Idx = i
			break
		}
	}
	if p2Idx < 64 {
		t.Fatalf("owner page 2 started before all 64 accounts got page 1 (idx=%d, total=%d)", p2Idx, len(events))
	}

	// Verify bounded response truncation when > poolSuggestMaxResults folders match.
	f.h.source = func(_ context.Context, a accountWithProvider) (connectors.GooglePoolSource, error) {
		return suggestSource{s: s, id: a.ID}, nil
	}
	ownerItems := make([]connectors.PoolFile, 0, poolSuggestMaxResults+5)
	memberItems := make([]connectors.PoolFile, 0, poolSuggestMaxResults+5)
	for i := range poolSuggestMaxResults + 5 {
		id := fmt.Sprintf("f-%03d", i)
		ownerItems = append(ownerItems, suggestFolder(id, id, "p-o", "Owner", "o@example.com", true, true, true, true))
		memberItems = append(memberItems, suggestFolder(id, id, "p-o", "Owner", "", false, true, true, true))
	}
	s.pages = map[uuid.UUID]map[string]connectors.PoolPage{
		f.owner: {"": {Items: ownerItems}},
		last:    {"": {Items: memberItems}},
	}
	resp, _ = f.suggest("")
	if resp.Metadata.Total != poolSuggestMaxResults+5 || len(resp.Data) != poolSuggestMaxResults || !resp.Metadata.Truncated || !resp.Metadata.Partial {
		t.Fatalf("truncation metadata wrong: total=%d len=%d truncated=%v partial=%v", resp.Metadata.Total, len(resp.Data), resp.Metadata.Truncated, resp.Metadata.Partial)
	}
}

type fairSource struct {
	s         *suggestScript
	id        uuid.UUID
	owner     uuid.UUID
	mu        *sync.Mutex
	events    *[]string
	active    *atomic.Int64
	maxActive *atomic.Int64
}

func (src fairSource) PoolInspect(context.Context, string) (connectors.PoolFolder, error) {
	return connectors.PoolFolder{}, connectors.ErrNotSupported
}
func (src fairSource) PoolList(context.Context, string, string) (connectors.PoolPage, error) {
	return connectors.PoolPage{}, connectors.ErrNotSupported
}
func (src fairSource) PoolDiscover(_ context.Context, token string) (connectors.PoolPage, error) {
	cur := src.active.Add(1)
	defer src.active.Add(-1)
	for {
		prev := src.maxActive.Load()
		if cur <= prev || src.maxActive.CompareAndSwap(prev, cur) {
			break
		}
	}
	label := "other:" + token
	if src.id == src.owner {
		label = "owner:" + token
	}
	src.mu.Lock()
	*src.events = append(*src.events, label)
	page := src.s.pages[src.id][token]
	src.mu.Unlock()
	return page, nil
}

func TestPoolSuggestionsAliasesByEmailOnlyPostgres(t *testing.T) {
	f, s := setupSuggest(t)
	ed2 := f.account(f.ws, "ed2", known(100, 50))
	f.setEmail(f.editor, "shared.alias@example.com")
	f.setEmail(ed2, "SHARED.ALIAS@example.com")
	// Neither editor owns any folder, so alias detection falls back to account_email.
	s.pages[f.owner] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{suggestFolder("f1", "Team", "p-o", "Owner", "o@example.com", true, true, true, true)}},
	}
	s.pages[f.editor] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{suggestFolder("f1", "Team", "p-o", "Owner", "", false, true, true, true)}},
	}
	s.pages[ed2] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{suggestFolder("f1", "Team", "p-o", "Owner", "", false, true, true, true)}},
	}
	resp, _ := f.suggest("")
	if len(resp.Data) != 1 || resp.Data[0].MemberAccountCount != 1 || resp.Data[0].EligibleAccountCount != 2 {
		t.Fatalf("email alias should collapse: %+v", resp.Data)
	}
}

func TestPoolSuggestionsPartialFailureAndBoundsPostgres(t *testing.T) {
	f, s := setupSuggest(t)
	s.pages[f.owner] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{suggestFolder("f1", "Team", "p-o", "Owner", "o@example.com", true, true, true, true)}},
	}
	s.pages[f.editor] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{suggestFolder("f1", "Team", "p-o", "Owner", "", false, true, true, true)}},
	}
	// Failing alias returns quota error on page 2 after returning an item on page 1.
	s.pages[f.alias] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{suggestFolder("f-bad", "Bad", "p-o", "Owner", "", false, true, true, true)}, Next: "p2"},
	}
	s.errs[f.alias] = map[string]error{"p2": fmt.Errorf("wrap: %w", connectors.ErrGoogleQuota)}
	s.errs[f.solo] = map[string]error{"": connectors.ErrGoogleAccountDenied}

	resp, raw := f.suggest("")
	if !resp.Metadata.Partial || resp.Metadata.FailedAccounts != 2 || len(resp.Data) != 1 || resp.Data[0].FolderID != "f1" {
		t.Fatalf("partial handling wrong: %+v raw=%s", resp, raw)
	}
	if strings.Contains(raw, "wrap:") {
		t.Fatalf("raw error text leaked: %s", raw)
	}
	gotStatus := map[uuid.UUID]string{}
	for _, a := range resp.Metadata.Accounts {
		gotStatus[a.AccountID] = a.Status
	}
	if gotStatus[f.alias] != "quota" || gotStatus[f.solo] != "denied" {
		t.Fatalf("account statuses wrong: %+v", gotStatus)
	}

	// Exceeding poolSuggestMaxPages stops cleanly and marks partial.
	s.errs = map[uuid.UUID]map[string]error{}
	s.pages[f.owner] = map[string]connectors.PoolPage{}
	for i := range poolSuggestMaxPages + 2 {
		tok := ""
		if i > 0 {
			tok = fmt.Sprintf("p%d", i)
		}
		s.pages[f.owner][tok] = connectors.PoolPage{Next: fmt.Sprintf("p%d", i+1)}
	}
	var ownerCalls atomic.Int64
	s.hook = func(account uuid.UUID) {
		if account == f.owner {
			ownerCalls.Add(1)
		}
	}
	resp, _ = f.suggest("")
	s.hook = nil
	if !resp.Metadata.Partial || resp.Metadata.PartialAccounts != 1 || ownerCalls.Load() != poolSuggestMaxPages {
		t.Fatalf("page cap not enforced: partial=%v partialAccounts=%d ownerCalls=%d", resp.Metadata.Partial, resp.Metadata.PartialAccounts, ownerCalls.Load())
	}

	// All accounts failing (including Google denials) returns 502, never local 403/404.
	for _, id := range []uuid.UUID{f.owner, f.editor, f.alias, f.solo} {
		s.errs[id] = map[string]error{"": connectors.ErrGoogleAccountDenied}
	}
	f.call("GET", "/suggestions", nil, 502, nil)
	for _, id := range []uuid.UUID{f.owner, f.editor, f.alias, f.solo} {
		s.errs[id] = map[string]error{"": connectors.ErrGoogleQuota}
	}
	f.call("GET", "/suggestions", nil, 429, nil)
	for _, id := range []uuid.UUID{f.owner, f.editor, f.alias, f.solo} {
		s.errs[id] = map[string]error{"": connectors.ErrPoolUnavailable}
	}
	f.call("GET", "/suggestions", nil, 502, nil)
}

func TestPoolSuggestionsPermissionsAndRacesPostgres(t *testing.T) {
	f, s := setupSuggest(t)
	s.pages[f.owner] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{suggestFolder("f1", "Team", "p-o", "Owner", "o@example.com", true, true, true, true)}},
	}
	s.pages[f.editor] = map[string]connectors.PoolPage{
		"": {Items: []connectors.PoolFile{suggestFolder("f1", "Team", "p-o", "Owner", "", false, true, true, true)}},
	}

	// Outsider and member are forbidden.
	f.call("GET", "/suggestions?outsider", nil, 403, nil)
	f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
	f.call("GET", "/suggestions", nil, 403, nil)
	f.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1", f.org)

	// Demotion during scan fails at response time.
	var once sync.Once
	s.hook = func(account uuid.UUID) {
		if account == f.owner {
			once.Do(func() {
				f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
			})
		}
	}
	f.call("GET", "/suggestions", nil, 403, nil)
	f.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1", f.org)

	// Account revoked during scan returns 409 conflict.
	var once2 sync.Once
	s.hook = func(account uuid.UUID) {
		if account == f.owner {
			once2.Do(func() {
				f.exec("UPDATE storage_accounts SET status='revoked' WHERE id=$1", f.editor)
			})
		}
	}
	f.call("GET", "/suggestions", nil, 409, nil)
	f.exec("UPDATE storage_accounts SET status='active' WHERE id=$1", f.editor)

	// Pool created concurrently during scan is excluded before response.
	var once3 sync.Once
	s.hook = func(account uuid.UUID) {
		if account == f.owner {
			once3.Do(func() {
				f.exec(`INSERT INTO storage_pools(workspace_id,name,folder_id,folder_name) VALUES($1,'Race','f1','Team')`, f.ws)
			})
		}
	}
	resp, _ := f.suggest("")
	if len(resp.Data) != 0 || resp.Metadata.Total != 0 {
		t.Fatalf("concurrently created pool leaked: %+v", resp.Data)
	}
	s.hook = nil

	// Fewer than two eligible accounts skips Google completely.
	f.exec("UPDATE storage_accounts SET deleted_at=now() WHERE id IN ($1,$2,$3)", f.editor, f.alias, f.solo)
	s.discovers.Store(0)
	resp, _ = f.suggest("")
	if resp.Metadata.ScannedAccounts != 0 || s.discovers.Load() != 0 {
		t.Fatalf("should skip scan with <2 accounts: meta=%+v discovers=%d", resp.Metadata, s.discovers.Load())
	}
}
