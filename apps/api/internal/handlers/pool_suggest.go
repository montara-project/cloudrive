package handlers

import (
	"cmp"
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const (
	poolSuggestMaxPages     = 5
	poolSuggestMaxFolders   = 2000
	poolSuggestMaxResults   = 100
	poolSuggestMaxIssueList = 50
)

type poolSuggestion struct {
	FolderID             string      `json:"folder_id"`
	Name                 string      `json:"name"`
	Owner                *poolPerson `json:"owner"`
	OwnerAccountCount    int         `json:"owner_account_count"`
	MemberAccountCount   int         `json:"member_account_count"`
	EligibleAccountCount int         `json:"eligible_account_count"`
}

type poolSuggestionAccount struct {
	AccountID   uuid.UUID `json:"account_id"`
	DisplayName string    `json:"display_name"`
	Email       *string   `json:"email"`
	Status      string    `json:"status"`
}

type poolDiscoverState struct {
	source  connectors.GooglePoolSource
	items   []connectors.PoolFile
	seen    map[string]bool
	permID  string
	next    string
	partial bool
	done    bool
	err     error
}

// discoverPoolPage reads one PoolDiscover page for an account, deduplicating
// folder IDs and bounding retained observations. Never calls PoolInspect or PoolList.
func (st *poolDiscoverState) step(ctx context.Context, open func() (connectors.GooglePoolSource, error)) {
	if st.done {
		return
	}
	if err := ctx.Err(); err != nil {
		st.err = err
		st.partial = true
		st.done = true
		return
	}
	if st.source == nil {
		source, err := open()
		if err != nil {
			st.err = err
			st.partial = true
			st.done = true
			return
		}
		st.source = source
	}
	page, err := st.source.PoolDiscover(ctx, st.next)
	if err != nil {
		// Discard partial observations on error, matching listPoolFolder.
		st.items = nil
		st.seen = nil
		st.permID = ""
		st.err = err
		st.partial = true
		st.done = true
		return
	}
	st.partial = st.partial || page.Partial
	for _, f := range page.Items {
		if !f.Folder || f.ID == "" || f.ID == "root" || f.Owner.PermissionID == "" {
			st.partial = true
			continue
		}
		if st.seen[f.ID] {
			continue
		}
		st.seen[f.ID] = true
		if f.OwnedByMe {
			if !f.Shared {
				continue
			}
			if st.permID == "" {
				st.permID = f.Owner.PermissionID
			} else if st.permID != f.Owner.PermissionID {
				st.items = nil
				st.seen = nil
				st.permID = ""
				st.err = connectors.ErrPoolUnavailable
				st.partial = true
				st.done = true
				return
			}
		}
		if !f.CanListChildren || !f.CanAddChildren {
			continue
		}
		if len(st.items) >= poolSuggestMaxFolders {
			st.partial = true
			st.done = true
			return
		}
		st.items = append(st.items, f)
	}
	if page.Next == "" {
		st.done = true
		return
	}
	st.next = page.Next
}

type poolSuggestionAgg struct {
	id             string
	name           string
	owner          connectors.PoolIdentity
	ownerPerm      string
	ownerEmails    map[string]bool
	owners         map[string]bool
	members        map[string]bool
	ownerAccounts  []poolAccount
	primaryMembers []poolAccount
	extraMembers   []poolAccount
	seenAccount    map[uuid.UUID]bool
	conflict       bool
}

type poolSuggestionCandidate struct {
	suggestion poolSuggestion
	accounts   []poolAccount
	partial    bool
}

type poolDiscoveryRun struct {
	all             []poolAccount
	candidates      []poolSuggestionCandidate
	disabled        map[string]bool
	partial         bool
	truncated       bool
	total           int
	failed          int
	partialAccounts int
	issues          []poolSuggestionAccount
}

func normEmail(email *string) string {
	if email == nil {
		return ""
	}
	return strings.ToLower(strings.TrimSpace(*email))
}

func aggregatePoolSuggestions(accounts []poolAccount, states []poolDiscoverState, existing map[string]bool) ([]poolSuggestion, bool) {
	cands, partial := aggregatePoolCandidates(accounts, states, existing)
	out := make([]poolSuggestion, len(cands))
	for i, c := range cands {
		out[i] = c.suggestion
	}
	return out, partial
}

func aggregatePoolCandidates(accounts []poolAccount, states []poolDiscoverState, existing map[string]bool) ([]poolSuggestionCandidate, bool) {
	partial := false
	emails := make([]string, len(accounts))
	permByEmail := map[string]string{}
	emailConflict := map[string]bool{}
	for i, a := range accounts {
		emails[i] = normEmail(a.AccountEmail)
		if states[i].err != nil {
			continue
		}
		if emails[i] != "" && states[i].permID != "" {
			if prev, ok := permByEmail[emails[i]]; ok && prev != states[i].permID {
				emailConflict[emails[i]] = true
			} else {
				permByEmail[emails[i]] = states[i].permID
			}
		}
	}
	for email := range emailConflict {
		delete(permByEmail, email)
	}

	// Pass 1: collect owned+shared writable folders and their owner identities.
	agg := map[string]*poolSuggestionAgg{}
	for i, st := range states {
		if st.err != nil {
			continue
		}
		for _, f := range st.items {
			if !f.OwnedByMe || !f.Shared || existing[f.ID] {
				continue
			}
			g := agg[f.ID]
			if g == nil {
				if len(agg) >= poolSuggestMaxFolders {
					partial = true
					continue
				}
				g = &poolSuggestionAgg{
					id:          f.ID,
					name:        f.Name,
					owner:       f.Owner,
					ownerPerm:   f.Owner.PermissionID,
					ownerEmails: map[string]bool{},
					owners:      map[string]bool{},
					members:     map[string]bool{},
					seenAccount: map[uuid.UUID]bool{},
				}
				agg[f.ID] = g
			}
			if g.ownerPerm != f.Owner.PermissionID {
				g.conflict = true
				partial = true
				continue
			}
			g.owners[f.Owner.PermissionID] = true
			if !g.seenAccount[accounts[i].ID] {
				g.seenAccount[accounts[i].ID] = true
				g.ownerAccounts = append(g.ownerAccounts, accounts[i])
			}
			if e := strings.ToLower(strings.TrimSpace(f.Owner.Email)); e != "" {
				g.ownerEmails[e] = true
			}
			if emails[i] != "" {
				g.ownerEmails[emails[i]] = true
			}
			if g.owner.Email == "" && f.Owner.Email != "" {
				g.owner.Email = f.Owner.Email
			}
			if g.owner.Name == "" && f.Owner.Name != "" {
				g.owner.Name = f.Owner.Name
			}
		}
	}

	// Pass 2: match writable sharedWithMe observations from distinct non-owner accounts.
	for i, st := range states {
		if st.err != nil {
			continue
		}
		for _, f := range st.items {
			if f.OwnedByMe {
				continue
			}
			g := agg[f.ID]
			if g == nil || g.conflict || f.Owner.PermissionID != g.ownerPerm {
				continue
			}
			perm := st.permID
			if perm == "" && emails[i] != "" {
				perm = permByEmail[emails[i]]
			}
			if perm != "" && perm == g.ownerPerm {
				continue
			}
			if emails[i] != "" && g.ownerEmails[emails[i]] {
				continue
			}
			var key string
			switch {
			case perm != "":
				key = "p:" + perm
			case emails[i] != "":
				key = "e:" + emails[i]
			default:
				key = "a:" + accounts[i].ID.String()
			}
			_, dupMember := g.members[key]
			g.members[key] = true
			if !g.seenAccount[accounts[i].ID] {
				g.seenAccount[accounts[i].ID] = true
				if dupMember {
					g.extraMembers = append(g.extraMembers, accounts[i])
				} else {
					g.primaryMembers = append(g.primaryMembers, accounts[i])
				}
			}
			if g.owner.Email == "" && f.Owner.Email != "" {
				g.owner.Email = f.Owner.Email
			}
			if g.owner.Name == "" && f.Owner.Name != "" {
				g.owner.Name = f.Owner.Name
			}
		}
	}

	out := []poolSuggestionCandidate{}
	for _, g := range agg {
		if g.conflict || len(g.owners) < 1 || len(g.members) < 1 {
			continue
		}
		// Keep one observed owner and distinct collaborators before extra
		// aliases so aliases cannot crowd out collaborators at poolMaxMembers.
		observed := make([]poolAccount, 0, len(g.ownerAccounts)+len(g.primaryMembers)+len(g.extraMembers))
		if len(g.ownerAccounts) > 0 {
			observed = append(observed, g.ownerAccounts[0])
		}
		observed = append(observed, g.primaryMembers...)
		observed = append(observed, g.extraMembers...)
		if len(g.ownerAccounts) > 1 {
			observed = append(observed, g.ownerAccounts[1:]...)
		}
		candPartial := false
		if len(observed) > poolMaxMembers {
			observed = observed[:poolMaxMembers]
			candPartial = true
		}
		out = append(out, poolSuggestionCandidate{
			suggestion: poolSuggestion{
				FolderID:             g.id,
				Name:                 g.name,
				Owner:                personOf(g.owner),
				OwnerAccountCount:    len(g.owners),
				MemberAccountCount:   len(g.members),
				EligibleAccountCount: len(g.owners) + len(g.members),
			},
			accounts: observed,
			partial:  candPartial,
		})
	}
	slices.SortFunc(out, func(a, b poolSuggestionCandidate) int {
		return cmp.Or(
			cmp.Compare(strings.ToLower(a.suggestion.Name), strings.ToLower(b.suggestion.Name)),
			cmp.Compare(a.suggestion.Name, b.suggestion.Name),
			cmp.Compare(a.suggestion.FolderID, b.suggestion.FolderID),
		)
	})
	return out, partial
}

func (h *poolHandler) discoverPoolCandidates(reqCtx, ctx context.Context, ws, user uuid.UUID, loadDisabled bool) (poolDiscoveryRun, error) {
	all, err := h.accounts(ctx, ws)
	if err != nil {
		return poolDiscoveryRun{}, err
	}
	// A pool needs one owner observation and a distinct writable collaborator.
	if len(all) < 2 {
		if err := h.tx(ctx, ws, user, func(tx *sql.Tx) error { return lockAccounts(ctx, tx, ws, all) }); err != nil {
			return poolDiscoveryRun{}, err
		}
		return poolDiscoveryRun{all: all, issues: []poolSuggestionAccount{}}, nil
	}

	states := make([]poolDiscoverState, len(all))
	for i := range states {
		states[i].seen = map[string]bool{}
	}
	googleCtx, googleCancel := context.WithTimeout(ctx, poolGoogleTimeout)
	defer googleCancel()

	// Fair round-robin scheduling: every account gets page 1 before any
	// account fetches page 2, capped by poolSuggestMaxPages and googleCtx.
	for range poolSuggestMaxPages {
		pending := make([]int, 0, len(states))
		for i := range states {
			if !states[i].done {
				pending = append(pending, i)
			}
		}
		if len(pending) == 0 {
			break
		}
		if googleCtx.Err() != nil {
			for _, idx := range pending {
				states[idx].err = googleCtx.Err()
				states[idx].partial = true
				states[idx].done = true
			}
			break
		}
		poolEach(len(pending), func(pos int) {
			idx := pending[pos]
			states[idx].step(googleCtx, func() (connectors.GooglePoolSource, error) {
				return h.open(googleCtx, all[idx])
			})
		})
	}
	if err := reqCtx.Err(); err != nil {
		return poolDiscoveryRun{}, err
	}

	partial, failed, partialAccounts := false, 0, 0
	var firstErr error
	issues := []poolSuggestionAccount{}
	for i := range states {
		st := &states[i]
		if !st.done && st.err == nil {
			st.partial = true
		}
		status := "ok"
		if st.err != nil {
			status = poolErrorStatus(st.err)
			failed++
			partial = true
			if firstErr == nil {
				firstErr = st.err
			}
		} else if st.partial {
			status = "partial"
			partialAccounts++
			partial = true
		}
		if status != "ok" && len(issues) < poolSuggestMaxIssueList {
			issues = append(issues, poolSuggestionAccount{
				AccountID:   all[i].ID,
				DisplayName: all[i].DisplayName,
				Email:       all[i].AccountEmail,
				Status:      status,
			})
		}
	}
	if failed == len(all) {
		// Never surface upstream Google denials (403/404) as local RBAC failures.
		if errors.Is(firstErr, connectors.ErrGoogleQuota) {
			return poolDiscoveryRun{}, driveError(firstErr)
		}
		return poolDiscoveryRun{}, apperr.New(apperr.KindBadGateway, "Connected Google Drive accounts could not be scanned right now")
	}

	existing := map[string]bool{}
	var disabled map[string]bool
	err = h.tx(ctx, ws, user, func(tx *sql.Tx) error {
		if err := lockAccounts(ctx, tx, ws, all); err != nil {
			return err
		}
		rows, err := tx.QueryContext(ctx, `SELECT folder_id FROM storage_pools WHERE workspace_id=$1`, ws)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var folderID string
			if err := rows.Scan(&folderID); err != nil {
				return err
			}
			existing[folderID] = true
		}
		if err := rows.Err(); err != nil {
			return err
		}
		if loadDisabled {
			disabled, err = loadDisabledFolders(ctx, tx, ws)
			return err
		}
		return nil
	})
	if err != nil {
		return poolDiscoveryRun{}, err
	}

	candidates, aggPartial := aggregatePoolCandidates(all, states, existing)
	total := len(candidates)
	// Auto filters disabled folders before applying its own verification budget.
	// Applying the UI cap here could hide all remaining eligible folders.
	truncated := !loadDisabled && total > poolSuggestMaxResults
	if truncated {
		candidates = candidates[:poolSuggestMaxResults]
	}
	partial = partial || aggPartial || truncated

	return poolDiscoveryRun{
		all:             all,
		candidates:      candidates,
		disabled:        disabled,
		partial:         partial,
		truncated:       truncated,
		total:           total,
		failed:          failed,
		partialAccounts: partialAccounts,
		issues:          issues,
	}, nil
}

// Suggestions detects candidate shared My Drive folders across all eligible
// Google accounts in this workspace using bounded parallelism and fair
// round-robin page scheduling under a deadline. It returns one bounded
// response for local pagination and never calls PoolInspect or PoolList.
func (h *poolHandler) Suggestions(c fiber.Ctx) error {
	ws, user, err := h.scope(c)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolTimeout)
	defer cancel()
	run, err := h.discoverPoolCandidates(c.Context(), ctx, ws, user, false)
	if err != nil {
		return err
	}
	if len(run.all) < 2 {
		return dtos.List(c, []poolSuggestion{}, dtos.Metadata{
			"total":            0,
			"partial":          false,
			"truncated":        false,
			"scanned_accounts": 0,
			"total_accounts":   len(run.all),
			"failed_accounts":  0,
			"partial_accounts": 0,
			"accounts":         []poolSuggestionAccount{},
		})
	}
	suggestions := make([]poolSuggestion, len(run.candidates))
	for i, cand := range run.candidates {
		suggestions[i] = cand.suggestion
	}
	return dtos.List(c, suggestions, dtos.Metadata{
		"total":            run.total,
		"partial":          run.partial,
		"truncated":        run.truncated,
		"scanned_accounts": len(run.all),
		"total_accounts":   len(run.all),
		"failed_accounts":  run.failed,
		"partial_accounts": run.partialAccounts,
		"accounts":         run.issues,
	})
}
