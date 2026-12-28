package handlers

import (
	"cmp"
	"context"
	"database/sql"
	"errors"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

const poolGoogleTimeout = 35 * time.Second

var poolFolderID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,256}$`)

// parsePoolFolder accepts a bare folder ID or a Google Drive folder URL.
func parsePoolFolder(raw string) (string, error) {
	id := strings.TrimSpace(raw)
	if strings.Contains(id, "/") {
		u, err := url.Parse(id)
		id = ""
		if err == nil && u.Scheme == "https" && u.Host == "drive.google.com" {
			parts := strings.Split(u.Path, "/")
			id = u.Query().Get("id")
			if i := slices.Index(parts, "folders"); i >= 0 && i+1 < len(parts) {
				id = parts[i+1]
			}
		}
	}
	if id == "root" || !poolFolderID.MatchString(id) {
		return "", apperr.New(apperr.KindBadRequest, "Enter a Google Drive folder ID or folder URL")
	}
	return id, nil
}

// poolCheck is one account's live view of a folder.
type poolCheck struct {
	account poolAccount
	source  connectors.GooglePoolSource
	folder  connectors.PoolFolder
	err     error
}

func (c poolCheck) capacity() poolCapacity {
	q := c.folder.Quota
	if c.err != nil || !q.LimitKnown {
		return poolCapacity{}
	}
	return poolCapacity{&q.Total, &q.Usage, &q.Free}
}

func (c poolCheck) canOwn() bool {
	f := c.folder
	return c.err == nil && f.OwnedByMe && f.InMyDrive && f.CanListChildren && f.CanAddChildren
}

func (c poolCheck) canJoin(owner string) bool {
	f := c.folder
	return c.err == nil && !f.OwnedByMe && f.Owner.PermissionID == owner && f.CanListChildren && f.CanAddChildren
}

func poolErrorStatus(err error) string {
	switch {
	case errors.Is(err, connectors.ErrDenied), errors.Is(err, connectors.ErrGoogleAccountDenied):
		return "denied"
	case errors.Is(err, connectors.ErrMissing), errors.Is(err, connectors.ErrNotSupported), errors.Is(err, connectors.ErrInvalidPath):
		return "missing"
	case errors.Is(err, connectors.ErrGoogleQuota):
		return "quota"
	case errors.Is(err, context.DeadlineExceeded):
		return "timeout"
	}
	return "unavailable"
}

// status judges a stored member against what Google reports now.
func (c poolCheck) status(m poolMember, owner string) string {
	f := c.folder
	switch {
	case c.err != nil:
		return poolErrorStatus(c.err)
	case f.Account.PermissionID != m.permissionID:
		return "identity_changed"
	case m.Role == "owner" && (!f.OwnedByMe || !f.InMyDrive), m.Role == "member" && f.Owner.PermissionID != owner:
		return "owner_changed"
	case !f.CanListChildren:
		return "denied"
	case !f.CanAddChildren:
		return "read_only"
	}
	return "ok"
}

// poolEach bounds parallel Google work per request.
func poolEach(n int, fn func(int)) {
	var wg sync.WaitGroup
	slots := make(chan struct{}, 8)
	for i := range n {
		slots <- struct{}{}
		wg.Go(func() {
			defer func() { <-slots }()
			fn(i)
		})
	}
	wg.Wait()
}

func (h *poolHandler) open(ctx context.Context, a poolAccount) (connectors.GooglePoolSource, error) {
	if h.source != nil {
		return h.source(ctx, a.accountWithProvider)
	}
	conn, err := ConnectorRegistry(h.app).For(ctx, connectors.AccountInput{ID: a.ID, Settings: a.Settings}, a.Provider.Protocol, a.Provider.Slug)
	if err != nil {
		return nil, err
	}
	source, ok := conn.(connectors.GooglePoolSource)
	if !ok {
		return nil, connectors.ErrNotSupported
	}
	return source, nil
}

func (h *poolHandler) inspect(ctx context.Context, accounts []poolAccount, folder string) []poolCheck {
	ctx, cancel := context.WithTimeout(ctx, poolGoogleTimeout)
	defer cancel()
	checks := make([]poolCheck, len(accounts))
	poolEach(len(accounts), func(i int) {
		c := poolCheck{account: accounts[i]}
		if c.source, c.err = h.open(ctx, c.account); c.err == nil {
			c.folder, c.err = c.source.PoolInspect(ctx, folder)
		}
		checks[i] = c
	})
	return checks
}

// verify rechecks every connected member against Google and stores the result.
// The returned pool holds the new statuses; checks only the usable members,
// owner first.
func (h *poolHandler) verify(ctx context.Context, ws, user, id uuid.UUID) (poolView, []poolCheck, error) {
	var started time.Time
	if err := h.app.DB.QueryRowContext(ctx, "SELECT clock_timestamp()").Scan(&started); err != nil {
		return poolView{}, nil, err
	}
	// Accounts before members: a later change to either is caught by the locks.
	all, err := h.accounts(ctx, ws)
	if err != nil {
		return poolView{}, nil, err
	}
	pool, err := loadPool(ctx, h.app.DB, ws, id)
	if err != nil {
		return poolView{}, nil, err
	}
	var accounts []poolAccount
	var owner string
	for _, m := range pool.Members {
		if m.Role == "owner" {
			owner = m.permissionID
		}
		if i := slices.IndexFunc(all, func(a poolAccount) bool { return a.ID == m.AccountID }); i >= 0 {
			accounts = append(accounts, all[i])
		}
	}
	checks := h.inspect(ctx, accounts, pool.FolderID)
	// A caller that went away says nothing about the accounts' health.
	if err := ctx.Err(); err != nil {
		return poolView{}, nil, err
	}
	err = h.tx(ctx, ws, user, func(tx *sql.Tx) error {
		if err := lockPool(ctx, tx, ws, id); err != nil {
			return err
		}
		if err := lockAccounts(ctx, tx, ws, accounts); err != nil {
			return err
		}
		for _, c := range checks {
			i := slices.IndexFunc(pool.Members, func(m poolMember) bool { return m.AccountID == c.account.ID })
			if err := storeCheck(ctx, tx, ws, id, pool.Members[i], c, owner, started); err != nil {
				return err
			}
		}
		pool, err = loadPool(ctx, tx, ws, id)
		return err
	})
	if err != nil {
		return poolView{}, nil, err
	}
	// Both this check and the newest stored one must allow the member.
	checks = slices.DeleteFunc(checks, func(c poolCheck) bool {
		i := slices.IndexFunc(pool.Members, func(m poolMember) bool { return m.AccountID == c.account.ID })
		if i < 0 || !pool.Members[i].usable() {
			return true
		}
		s := c.status(pool.Members[i], owner)
		return s != "ok" && s != "read_only"
	})
	return pool, checks, nil
}

func storeCheck(ctx context.Context, tx *sql.Tx, ws, pool uuid.UUID, m poolMember, c poolCheck, owner string, started time.Time) error {
	status, size := c.status(m, owner), c.capacity()
	var before string
	err := tx.QueryRowContext(ctx, `UPDATE storage_pool_members m SET status=$3,total_bytes=$4,used_bytes=$5,free_bytes=$6,checked_at=$7
 FROM storage_pool_members old WHERE (old.pool_id,old.account_id)=(m.pool_id,m.account_id)
 AND m.pool_id=$1 AND m.account_id=$2 AND m.checked_at<=$7 RETURNING old.status`,
		pool, m.AccountID, status, size.Total, size.Used, size.Free, started).Scan(&before)
	// A newer check, or the member's removal, already won.
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if status != "ok" && status != "read_only" {
		if _, err := tx.ExecContext(ctx, `DELETE FROM storage_pool_access WHERE pool_id=$1 AND account_id=$2`, pool, m.AccountID); err != nil {
			return err
		}
	}
	if c.err == nil && m.Role == "owner" {
		if _, err := tx.ExecContext(ctx, `UPDATE storage_pools SET folder_name=$2,folder_owner_name=$3,folder_owner_email=$4 WHERE id=$1`,
			pool, c.folder.Name, c.folder.Owner.Name, c.folder.Owner.Email); err != nil {
			return err
		}
	}
	if before == status {
		return nil
	}
	return recordPoolEvent(ctx, tx, poolEvent{Workspace: ws, Pool: pool, Account: m.AccountID, Action: "health_changed", Reason: status})
}

type poolCrumb struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// path proves live that folder descends from the pool root, by following the
// parents Google reports. A stored index could predate a move out of the pool.
func (h *poolHandler) path(ctx context.Context, pool poolView, checks []poolCheck, folder string) ([]poolCrumb, error) {
	root := poolCrumb{pool.FolderID, pool.FolderName}
	if folder == pool.FolderID {
		return []poolCrumb{root}, nil
	}
	if len(checks) == 0 {
		return nil, apperr.New(apperr.KindBadGateway, "No pool account can open this folder right now")
	}
	ctx, cancel := context.WithTimeout(ctx, poolGoogleTimeout)
	defer cancel()
	var failure error
	for _, c := range checks {
		trail := []poolCrumb{}
		for id := folder; ; {
			if id == pool.FolderID {
				slices.Reverse(trail)
				return append([]poolCrumb{root}, trail...), nil
			}
			// A parent cycle never reaches the root.
			if id == "" || len(trail) == 50 || slices.ContainsFunc(trail, func(c poolCrumb) bool { return c.ID == id }) {
				break
			}
			page, err := c.source.PoolList(ctx, id, "")
			if err != nil {
				if s := poolErrorStatus(err); s != "denied" && s != "missing" {
					failure = err
				}
				break
			}
			trail = append(trail, poolCrumb{id, page.Folder.Name})
			id = page.Folder.ParentID
		}
	}
	if failure != nil {
		return nil, driveError(failure)
	}
	// An unavailable member may be the only one with access to this child.
	for _, m := range pool.Members {
		if m.Status == "quota" {
			return nil, driveError(connectors.ErrGoogleQuota)
		}
	}
	if slices.ContainsFunc(pool.Members, poolMemberUnclear) {
		return nil, apperr.New(apperr.KindBadGateway, "Folder access could not be checked. Try again later.")
	}
	return nil, apperr.New(apperr.KindNotFound, "Folder not found in this pool")
}

type poolCandidate struct {
	Account             accountWithProvider
	Source              connectors.GooglePoolSource
	PermissionID, Email string
	Free                int64
	LimitKnown          bool
	Epoch               uuid.UUID
}

type poolTarget struct {
	ID                           uuid.UUID
	Name, RootFolderID, FolderID string
}

// candidates returns the accounts that can add a file to folder right now,
// most free space first. An empty folder means the pool folder. Members are
// distinct Google identities by constraint.
func (h *poolHandler) candidates(ctx context.Context, ws, user, id uuid.UUID, folder string) (poolTarget, []poolCandidate, error) {
	pool, checks, err := h.verify(ctx, ws, user, id)
	if err != nil {
		return poolTarget{}, nil, err
	}
	if folder == "" {
		folder = pool.FolderID
	}
	if _, err := h.path(ctx, pool, checks, folder); err != nil {
		return poolTarget{}, nil, err
	}
	checks = slices.DeleteFunc(checks, func(c poolCheck) bool { return !c.folder.CanAddChildren })
	if folder != pool.FolderID {
		accounts := make([]poolAccount, len(checks))
		for i, c := range checks {
			accounts[i] = c.account
		}
		identities := checks
		checks = h.inspect(ctx, accounts, folder)
		for i := range checks {
			if checks[i].folder.Account.PermissionID != identities[i].folder.Account.PermissionID {
				checks[i].folder.CanAddChildren = false
			}
		}
	}
	out := []poolCandidate{}
	for _, c := range checks {
		f := c.folder
		if c.err != nil || !f.CanAddChildren {
			continue
		}
		out = append(out, poolCandidate{Account: c.account.accountWithProvider, Source: c.source, PermissionID: f.Account.PermissionID,
			Email: f.Account.Email, Free: f.Quota.Free, LimitKnown: f.Quota.LimitKnown, Epoch: c.account.Epoch})
	}
	slices.SortFunc(out, func(a, b poolCandidate) int {
		if a.LimitKnown != b.LimitKnown {
			if a.LimitKnown {
				return -1
			}
			return 1
		}
		return cmp.Or(cmp.Compare(b.Free, a.Free), slices.Compare(a.Account.ID[:], b.Account.ID[:]))
	})
	return poolTarget{ID: pool.ID, Name: pool.Name, RootFolderID: pool.FolderID, FolderID: folder}, out, nil
}
