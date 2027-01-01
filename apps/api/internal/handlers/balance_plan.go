package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

const (
	balanceIndexed   = 300 // index rows considered
	balanceInspected = 120 // of those, files read live
)

// balanceNoPlan is an expected outcome, stored as the policy's last result.
type balanceNoPlan string

func (r balanceNoPlan) Error() string {
	return map[balanceNoPlan]string{
		"below_trigger":    "This account is already below its target",
		"no_candidates":    "No eligible large, old files were found in the index",
		"no_destination":   "No other account has room for these files above its reserve and below its target",
		"open_proposal":    "Review or dismiss the open proposal for this account first",
		"capacity_unknown": "This account has no known storage limit",
	}[r]
}

type balanceTarget struct {
	account  poolAccount
	source   connectors.GoogleBalanceSource
	identity string
	personal bool
	left     int64
	folders  map[string]bool
}

type balancePick struct {
	file   connectors.BalanceFile
	target *balanceTarget
	folder string
	method string
}

// pendingOffers counts ownership transfers that will still charge this quota.
func pendingOffers(ctx context.Context, q poolExec, identity string) (n int64, err error) {
	err = q.QueryRowContext(ctx, `SELECT COALESCE(sum(size_bytes),0) FROM balance_ownerships
 WHERE destination_identity=$1 AND state IN ('requesting','pending','accepting')`, identity).Scan(&n)
	return
}

// targets reads every possible destination live. Accounts of one Google user
// share a quota, so only the first of them counts.
func (b *balanceHandler) targets(ctx context.Context, ws uuid.UUID, accounts []poolAccount, policies []balancePolicy, self string, allowed []uuid.UUID) ([]*balanceTarget, error) {
	accounts = slices.DeleteFunc(slices.Clone(accounts), func(a poolAccount) bool {
		return len(allowed) > 0 && !slices.Contains(allowed, a.ID)
	})
	found := make([]*balanceTarget, len(accounts))
	poolEach(len(accounts), func(i int) {
		a := accounts[i]
		room, err := b.link.Room(ctx, ws, a.ID)
		if err != nil || !room.Known || room.Identity == "" || room.Identity == self {
			return
		}
		source, err := b.open(ctx, a)
		if err != nil {
			return
		}
		id, quota, err := source.BalanceAccount(ctx)
		if err != nil || id.PermissionID != room.Identity {
			return
		}
		p := policies[slices.IndexFunc(policies, func(p balancePolicy) bool { return p.Account == a.ID })]
		// Filling an account past its own target would only move the problem.
		left := min(room.Available, room.Total/100*p.Target-room.Used)
		found[i] = &balanceTarget{account: a, source: source, identity: room.Identity, personal: quota.LimitKnown, left: left, folders: map[string]bool{}}
	})
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	var out []*balanceTarget
	for _, t := range found {
		if t == nil || slices.ContainsFunc(out, func(o *balanceTarget) bool { return o.identity == t.identity }) {
			continue
		}
		pending, err := pendingOffers(ctx, b.pools.app.DB, t.identity)
		if err != nil {
			return nil, err
		}
		if t.left -= pending; t.left > 0 {
			out = append(out, t)
		}
	}
	return out, nil
}

// indexed lists owned files by size times age. The index only suggests: every
// file is read live before it is proposed. files and bytes count every match.
func (b *balanceHandler) indexed(ctx context.Context, account uuid.UUID, p balancePolicy) (ids []string, files, bytes int64, err error) {
	types, err := json.Marshal(append([]string{}, p.Types...))
	if err != nil {
		return nil, 0, 0, err
	}
	tx, err := b.pools.app.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, 0, 0, err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, "SET LOCAL statement_timeout='20s'"); err != nil {
		return nil, 0, 0, err
	}
	rows, err := tx.QueryContext(ctx, `SELECT f.id,count(*) OVER (),(sum(f.size) OVER ())::bigint FROM (SELECT entry->>'id' AS id,lower(entry->>'name') AS name,lower(entry->>'content_type') AS mime,(entry->>'size')::bigint AS size,(entry->>'last_modified')::timestamptz AS modified
 FROM category_files WHERE account_id=$1 AND scan_drive='' AND COALESCE(entry->>'source','my_drive')='my_drive' AND`+notVirtualBlob("search_name")+`) f
 WHERE f.size>=$2 AND f.modified<=now()-make_interval(days=>$3)
 AND ($5::jsonb='[]' OR EXISTS(SELECT FROM jsonb_array_elements_text($5::jsonb) t
  WHERE CASE WHEN strpos(t,'/')=0 THEN right(f.name,length(t)+1)='.'||t ELSE f.mime LIKE replace(t,'*','%') END))
 AND NOT EXISTS(SELECT FROM balance_ownerships o WHERE o.file_id=f.id AND o.state NOT IN ('completed','canceled','failed'))
 AND NOT EXISTS(SELECT FROM balance_items i JOIN balance_proposals p ON p.id=i.proposal_id
  WHERE i.file_id=f.id AND i.state IN ('submitting','submitted') AND p.decided_at>now()-interval '7 days')
 ORDER BY f.size::numeric*extract(epoch FROM now()-f.modified) DESC,f.id LIMIT $4`, account, p.MinSize, p.MinAge, balanceIndexed, string(types))
	if err != nil {
		return nil, 0, 0, err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		if err := rows.Scan(&id, &files, &bytes); err != nil {
			return nil, 0, 0, err
		}
		ids = append(ids, id)
	}
	return ids, files, bytes, rows.Err()
}

// balanceMovable reports whether the live file may leave its account.
func balanceMovable(f connectors.BalanceFile, owner string) bool {
	return f.OwnedByMe && f.Owner == owner && !f.Folder && !connectors.IsVirtualBlob(f.Name) && !strings.HasPrefix(f.MimeType, "application/vnd.google-apps.") &&
		f.Size > 0 && f.MD5 != ""
}

func pickTarget(targets []*balanceTarget, size int64, ok func(*balanceTarget) bool) *balanceTarget {
	var best *balanceTarget
	for _, t := range targets {
		if t.left >= size && (best == nil || t.left > best.left) && ok(t) {
			best = t
		}
	}
	return best
}

func (b *balanceHandler) pick(ctx context.Context, f connectors.BalanceFile, p balancePolicy, personal bool, targets []*balanceTarget) *balancePick {
	any := func(*balanceTarget) bool { return true }
	pick := &balancePick{file: f, method: "transfer"}
	switch {
	case !f.Shared:
		if f.CanCopy && f.CanTrash {
			pick.target = pickTarget(targets, f.Size, any)
		}
	case p.Shared == "ownership":
		// Keeps the file ID, links, grants and folder.
		if f.CanShare && personal {
			pick.method = "ownership"
			pick.target = pickTarget(targets, f.Size, func(t *balanceTarget) bool { return t.personal })
		}
	case p.Shared == "copy":
		if f.CanCopy && f.CanTrash && f.ParentID != "" {
			pick.folder = f.ParentID
			pick.target = pickTarget(targets, f.Size, func(t *balanceTarget) bool {
				ok, known := t.folders[f.ParentID]
				if !known {
					ok, _ = t.source.BalanceFolder(ctx, f.ParentID)
					t.folders[f.ParentID] = ok
				}
				return ok
			})
		}
	}
	if pick.target == nil {
		return nil
	}
	pick.target.left -= f.Size
	return pick
}

// propose stores a proposal and never changes a file.
func (b *balanceHandler) propose(ctx context.Context, ws, user, account uuid.UUID, origin string) (uuid.UUID, error) {
	db := b.pools.app.DB
	// Accounts before live reads: a later change is caught by the epoch.
	accounts, err := b.pools.accounts(ctx, ws)
	if err != nil {
		return uuid.Nil, err
	}
	i := slices.IndexFunc(accounts, func(a poolAccount) bool { return a.ID == account })
	if i < 0 {
		return uuid.Nil, apperr.New(apperr.KindNotFound, "Google account not found in this workspace")
	}
	policies, err := loadPolicies(ctx, db, ws)
	if err != nil {
		return uuid.Nil, err
	}
	// An account connected or removed between the two reads.
	accounts = slices.DeleteFunc(accounts, func(a poolAccount) bool {
		return !slices.ContainsFunc(policies, func(p balancePolicy) bool { return p.Account == a.ID })
	})
	if i = slices.IndexFunc(accounts, func(a poolAccount) bool { return a.ID == account }); i < 0 {
		return uuid.Nil, errPoolChanged
	}
	from := accounts[i]
	p := policies[slices.IndexFunc(policies, func(p balancePolicy) bool { return p.Account == account })]
	var open bool
	if err := db.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM balance_proposals WHERE source_account_id=$1 AND state='open' AND expires_at>now())`, account).Scan(&open); err != nil {
		return uuid.Nil, err
	}
	if open {
		return uuid.Nil, balanceNoPlan("open_proposal")
	}
	room, err := b.link.Room(ctx, ws, account)
	if err != nil {
		return uuid.Nil, err
	}
	archive := p.Archive != nil
	if !archive && (!room.Known || room.Total <= 0) || room.Identity == "" {
		return uuid.Nil, balanceNoPlan("capacity_unknown")
	}
	target := room.Total / 100 * p.Target
	if !archive && (room.Used <= target || origin == "schedule" && room.Used < room.Total/100*p.Trigger) {
		return uuid.Nil, balanceNoPlan("below_trigger")
	}
	source, err := b.open(ctx, from)
	if err != nil {
		return uuid.Nil, err
	}
	id, quota, err := source.BalanceAccount(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	if id.PermissionID != room.Identity {
		return uuid.Nil, errPoolChanged
	}
	var targets []*balanceTarget
	if archive {
		targets, err = b.archiveTargets(ctx, ws, accounts, policies, room.Identity, *p.Archive)
	} else {
		targets, err = b.targets(ctx, ws, accounts, policies, room.Identity, p.Destinations)
	}
	if err != nil {
		return uuid.Nil, err
	}
	if len(targets) == 0 {
		return uuid.Nil, balanceNoPlan("no_destination")
	}
	ids, matched, matchedBytes, err := b.indexed(ctx, account, p)
	if err != nil {
		return uuid.Nil, err
	}
	ids = ids[:min(len(ids), balanceInspected)]
	var picks []balancePick
	var freed int64
	eligible := false
	enough := func() bool { return len(picks) >= p.MaxItems || !archive && room.Used-freed <= target }
	var failure error
	for chunk := range slices.Chunk(ids, 8) {
		files := make([]connectors.BalanceFile, len(chunk))
		errs := make([]error, len(chunk))
		poolEach(len(chunk), func(i int) { files[i], errs[i] = source.BalanceFile(ctx, chunk[i]) })
		for i, f := range files {
			if errs[i] != nil {
				if isTransientPoolError(errs[i]) {
					failure = errs[i]
				}
				continue
			}
			// Quota is zero when the file does not count against this account.
			if !balanceMovable(f, room.Identity) || f.Quota <= 0 || f.Size < p.MinSize || time.Since(f.ModifiedAt) < time.Duration(p.MinAge)*24*time.Hour {
				continue
			}
			// Cold storage cannot keep the people a file is shared with.
			if archive && (f.Shared || !f.CanCopy || !f.CanTrash || len(p.Types) > 0 && !fileTypeMatches(p.Types, f.Name, f.MimeType)) {
				continue
			}
			eligible = true
			if enough() {
				break
			}
			if pick := b.pick(ctx, f, p, quota.LimitKnown, targets); pick != nil {
				picks, freed = append(picks, *pick), freed+f.Quota
			}
		}
		if enough() {
			break
		}
	}
	if err := ctx.Err(); err != nil {
		return uuid.Nil, err
	}
	switch {
	case len(picks) > 0:
	case failure != nil:
		return uuid.Nil, failure
	case eligible:
		return uuid.Nil, balanceNoPlan("no_destination")
	default:
		return uuid.Nil, balanceNoPlan("no_candidates")
	}
	kind := "balance"
	if archive {
		kind, target = "archive", max(room.Used-freed, 0)
	}
	var proposal uuid.UUID
	err = b.pools.tx(ctx, ws, user, func(tx *sql.Tx) error {
		locked := []poolAccount{from}
		for _, t := range targets {
			if slices.ContainsFunc(picks, func(k balancePick) bool { return k.target == t }) {
				locked = append(locked, t.account)
			}
		}
		if err := lockAccountsFrom(ctx, tx, ws, locked, balanceAccountSources); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `UPDATE balance_proposals SET state='expired' WHERE source_account_id=$1 AND state='open' AND expires_at<=now()`, account); err != nil {
			return err
		}
		err := tx.QueryRowContext(ctx, `INSERT INTO balance_proposals(workspace_id,source_account_id,source_epoch,source_identity,origin,used_bytes,total_bytes,target_bytes,estimated_bytes,created_by,kind,matched_files,matched_bytes)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT(source_account_id) WHERE state='open' DO NOTHING RETURNING id`,
			ws, account, from.Epoch, room.Identity, origin, room.Used, room.Total, target, freed, user, kind, matched, matchedBytes).Scan(&proposal)
		if errors.Is(err, sql.ErrNoRows) {
			return balanceNoPlan("open_proposal")
		}
		if err != nil {
			return err
		}
		for _, k := range picks {
			f, t := k.file, k.target
			if _, err := tx.ExecContext(ctx, `INSERT INTO balance_items(proposal_id,file_id,name,size_bytes,md5,modified_at,shared,destination_account_id,destination_epoch,destination_identity,folder_id,method)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, proposal, f.ID, f.Name, f.Size, f.MD5, f.ModifiedAt, f.Shared, t.account.ID, t.account.Epoch, t.identity, k.folder, k.method); err != nil {
				return err
			}
		}
		return nil
	})
	return proposal, err
}
