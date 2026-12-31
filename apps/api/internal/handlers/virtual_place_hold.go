package handlers

import (
	"cmp"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
)

const virtualReadingAge = 30 * time.Second

// virtualReading is one member's quota. It stays usable for a while, because
// every write finished since checked is counted on top of it.
type virtualReading struct {
	virtualTarget
	total   *int64
	used    int64
	checked time.Time // database time before the provider was asked
	at      time.Time
	account capacityAccount
	err     error
}

// shortcut: parallel writes with an expired reading each ask the provider, share one request per account if Google rate limits show up.
var virtualReadings = struct {
	sync.Mutex
	byAccount map[uuid.UUID]virtualReading
}{byAccount: map[uuid.UUID]virtualReading{}}

// readVirtualMembers reports whether any reading came from the cache.
func readVirtualMembers(ctx context.Context, a *app.Application, ws uuid.UUID, list []virtualMember, only uuid.UUID, fresh bool) (map[uuid.UUID]virtualReading, bool) {
	reads, cached := map[uuid.UUID]virtualReading{}, false
	var due []uuid.UUID
	virtualReadings.Lock()
	for _, m := range list {
		if !m.Active || only != uuid.Nil && m.Account != only {
			continue
		}
		if r, ok := virtualReadings.byAccount[m.Account]; ok && !fresh && r.Epoch == m.Epoch && time.Since(r.at) < virtualReadingAge {
			reads[m.Account], cached = r, true
		} else {
			due = append(due, m.Account)
		}
	}
	virtualReadings.Unlock()
	got := make([]virtualReading, len(due))
	poolEach(len(due), func(i int) { got[i] = readVirtual(ctx, a, ws, due[i]) })
	virtualReadings.Lock()
	for _, r := range got {
		reads[r.Account] = r
		if ctx.Err() == nil {
			virtualReadings.byAccount[r.Account] = r
		}
	}
	virtualReadings.Unlock()
	for id, r := range reads { // the registry notices changed credentials
		if r.err == nil {
			r.Conn, r.err = openCapacityAccount(ctx, a, r.account)
			reads[id] = r
		}
	}
	return reads, cached
}

func readVirtual(ctx context.Context, a *app.Application, ws, id uuid.UUID) virtualReading {
	out := virtualReading{at: time.Now()}
	out.Account = id
	if out.account, out.err = loadCapacityAccount(ctx, a.DB, ws, id); out.err != nil {
		return out
	}
	if out.virtualTarget, out.err = virtualTargetOf(ctx, a, out.account); out.err != nil {
		return out
	}
	out.checked = out.account.Checked
	r, err := readCapacity(ctx, a, out.account, false)
	if err != nil && !errors.Is(err, connectors.ErrNotSupported) { // SMB reports no quota
		out.err = err
	}
	out.Identity, out.total, out.used = r.Identity, r.Total, r.Used
	return out
}

func openCapacityAccount(ctx context.Context, a *app.Application, account capacityAccount) (connectors.Connector, error) {
	return ConnectorRegistry(a).For(ctx, connectors.AccountInput{ID: account.ID, Settings: account.Settings}, account.Provider.Protocol, account.Provider.Slug)
}

// virtualTargetOf names the storage location from the settings and credentials
// the connector uses. Keys, passwords, profile data and connection options
// are left out: they can change while the files stay where they are.
func virtualTargetOf(ctx context.Context, a *app.Application, account capacityAccount) (virtualTarget, error) {
	out := virtualTarget{Account: account.ID, Epoch: account.Epoch, Provider: account.Provider.Slug}
	var place struct {
		Folder string `json:"root_folder_id"`
		Item   string `json:"root_item_id"`
		Drive  string `json:"drive_id"`
		Path   string `json:"root_path"`
		Prefix string `json:"root_prefix"`
		Share  string `json:"share"`
	}
	_ = json.Unmarshal(account.Settings, &place) // the connector rejects invalid settings
	var parts []string
	switch account.Provider.Protocol {
	case "s3_compatible":
		list := []models.StorageAccount{account.StorageAccount}
		if err := a.Repositories.StorageAccount.DescribeSources(ctx, list); err != nil {
			return out, err
		}
		if list[0].Source == nil {
			return out, connectors.ErrPoolUnavailable
		}
		parts = []string{list[0].Source.Endpoint, list[0].Source.Bucket, list[0].Source.Root}
	case "local", "smb":
		raw, err := ConnectorRegistry(a).Credentials(ctx, account.ID)
		if err != nil {
			return out, err
		}
		var c struct{ Subfolder, Host, Port, Share string }
		if err = json.Unmarshal(raw, &c); err != nil {
			return out, connectors.ErrPoolUnavailable // the JSON error can quote a credential
		}
		if account.Provider.Protocol == "local" {
			parts = []string{path.Join(os.Getenv("LOCAL_STORAGE_ROOT"), c.Subfolder)}
		} else {
			parts = []string{strings.ToLower(c.Host), cmp.Or(c.Port, "445"), strings.ToLower(cmp.Or(place.Share, c.Share)), strings.Trim(place.Prefix, "/")}
		}
	default:
		parts = []string{account.ExternalAccountID, cmp.Or(place.Folder, "root"), place.Drive, cmp.Or(place.Item, "root"), place.Path}
	}
	raw, _ := json.Marshal(parts)
	sum := sha256.Sum256(raw)
	out.Owner = account.Provider.Slug + ":" + hex.EncodeToString(sum[:])
	return out, nil
}

// virtualOpen opens an account for reads and deletes, also when it is full.
func virtualOpen(ctx context.Context, a *app.Application, ws, account uuid.UUID) (virtualTarget, error) {
	source, err := loadCapacityAccount(ctx, a.DB, ws, account)
	if isNotFound(err) {
		return virtualTarget{}, connectors.ErrPoolUnavailable
	}
	if err != nil {
		return virtualTarget{}, err
	}
	out, err := virtualTargetOf(ctx, a, source)
	if err == nil {
		out.Conn, err = openCapacityAccount(ctx, a, source)
	}
	if err != nil {
		a.Logger.Warn("virtual pool account did not open", "account", account, "error", err)
		return virtualTarget{}, connectors.ErrPoolUnavailable
	}
	return out, nil
}

// virtualConfirm rechecks the space right before the bytes are committed.
func virtualConfirm(ctx context.Context, a *app.Application, ws, pool, id uuid.UUID) error {
	var account uuid.UUID
	var identity string
	var bytes int64
	err := a.DB.QueryRowContext(ctx, `SELECT h.account_id,h.identity,h.bytes FROM storage_capacity_holds h JOIN virtual_placements v ON v.id=h.id
 WHERE h.id=$1 AND h.workspace_id=$2 AND v.pool_id=$3 AND h.finished_at IS NULL AND h.expires_at>now()`, id, ws, pool).Scan(&account, &identity, &bytes)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrCapacityHoldGone
	}
	if err != nil {
		return err
	}
	return virtualRooms(ctx, a, ws, pool, id, account, true, func(tx *sql.Tx, p *virtualMembership) error {
		i := slices.IndexFunc(p.members, func(m virtualMember) bool { return m.Account == account })
		if i < 0 || !p.members[i].ok {
			return connectors.ErrPoolUnavailable
		}
		m := p.members[i]
		if m.read.Identity != identity { // the account now is another user
			return ErrCapacityHoldGone
		}
		if m.Room != nil && !capacityFits(*m.Room, bytes) {
			return errVirtualFull
		}
		return capacityChanged(tx.ExecContext(ctx, `UPDATE storage_capacity_holds SET committing=true,expires_at=clock_timestamp()+interval '1 hour'
 WHERE id=$1 AND account_id=$2 AND bytes=$3 AND finished_at IS NULL AND expires_at>now()`, id, account, bytes))
	})
}

func virtualExtend(ctx context.Context, a *app.Application, id uuid.UUID) error {
	return (&s3GatewayHandler{app: a}).ExtendCapacity(ctx, id)
}

func virtualWritten(ctx context.Context, a *app.Application, id uuid.UUID) error {
	return (&s3GatewayHandler{app: a}).FinishCapacity(ctx, id, true)
}

func virtualRelease(ctx context.Context, a *app.Application, id uuid.UUID) error {
	return virtualForget(ctx, a.DB, id)
}

// virtualForget is for a write that proved absent or was deleted at the
// provider. A finished hold stays, older readings still include it.
func virtualForget(ctx context.Context, q poolExec, id uuid.UUID) error {
	_, err := q.ExecContext(ctx, `WITH hold AS (DELETE FROM storage_capacity_holds WHERE id=$1 AND finished_at IS NULL)
DELETE FROM virtual_placements WHERE id=$1`, id)
	return err
}

// Dropbox and OneDrive report the status of an upload only as text.
var virtualUploadStatus = regexp.MustCompile(`^(dropbox|onedrive) upload failed: status (4(0[0-79]|[1-9]\d)|507):`)
var virtualFileStatus = regexp.MustCompile(`^(dropbox|onedrive) upload failed: status (400|411|412|413|416):`)

// virtualRejected reports a definite refusal. Timeouts and server errors can
// hide a stored file, so they are not one.
func virtualRejected(err error) bool {
	if err == nil {
		return false
	}
	for _, known := range []error{connectors.ErrPoolStorageFull, connectors.ErrGoogleQuota, connectors.ErrDenied, connectors.ErrMissing} {
		if errors.Is(err, known) {
			return true
		}
	}
	var s3 minio.ErrorResponse
	if errors.As(err, &s3) {
		return s3.StatusCode >= 400 && s3.StatusCode < 500 && s3.StatusCode != 408 || s3.StatusCode == 507
	}
	return virtualUploadStatus.MatchString(err.Error())
}

const virtualCooldown = 10 * time.Minute

type virtualCooling struct {
	epoch uuid.UUID // changed credentials or settings end the cooldown
	until time.Time
}

// virtualRefusals remembers the members that refused a write, by account. An
// upload cannot be replayed, but the client's next try goes elsewhere.
// shortcut: each process learns this by itself, move it to the database if one retry per server becomes a problem.
var virtualRefusals sync.Map

// virtualCool puts a member behind the others when err is a refusal of the
// account. A refusal of one file, such as a bad length, says nothing about it.
func virtualCool(t virtualTarget, err error) {
	if !virtualRejected(err) {
		return
	}
	var s3 minio.ErrorResponse
	if errors.As(err, &s3) && !slices.Contains([]int{401, 403, 404, 429, 507}, s3.StatusCode) || virtualFileStatus.MatchString(err.Error()) {
		return
	}
	virtualRefusals.Store(t.Account, virtualCooling{t.Epoch, time.Now().Add(virtualCooldown)})
}

func virtualCooled(account, epoch uuid.UUID) bool {
	v, ok := virtualRefusals.Load(account)
	return ok && v.(virtualCooling).epoch == epoch && time.Now().Before(v.(virtualCooling).until)
}

// virtualMemberUse is what one pool stores on a member. Free is nil when
// unknown.
type virtualMemberUse struct {
	AccountID uuid.UUID
	Status    string
	Used      int64
	Free      *int64
}

func virtualMembers(ctx context.Context, a *app.Application, ws, pool uuid.UUID) ([]virtualMemberUse, error) {
	var out []virtualMemberUse
	err := virtualRooms(ctx, a, ws, pool, uuid.Nil, uuid.Nil, false, func(_ *sql.Tx, p *virtualMembership) error {
		for _, m := range p.members {
			use := virtualMemberUse{AccountID: m.Account, Status: "ok", Used: m.Used}
			switch {
			case !m.Active:
				use.Status = "disconnected"
			case !m.ok:
				use.Status = "unavailable"
			case m.Room != nil:
				free := max(*m.Room, 0)
				use.Free = &free
			}
			out = append(out, use)
		}
		return nil
	})
	return out, err
}
