package handlers

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const (
	capacityTimeout = 25 * time.Second
	capacityEvery   = 6 * time.Hour // age at which the sampler measures again
	capacityRetry   = time.Hour     // pause after a failed measurement
	capacityManual  = time.Minute   // shortest gap between manual measurements
	capacityBatch   = 50
	capacityDays    = 90
)

type capacityReading struct {
	Identity, Kind string
	Total          *int64
	Used           int64
	Drive, Trash   *int64
	Partial        bool
}

type capacityAccount struct {
	poolAccount
	Checked time.Time // database time before the provider is asked
}

// The usage scan lists every object, so its results are shared for 15 minutes.
var capacityS3Usage connectors.S3UsageCache

func loadCapacityAccount(ctx context.Context, db poolExec, ws, id uuid.UUID) (capacityAccount, error) {
	var a capacityAccount
	var settings []byte
	err := db.QueryRowContext(ctx, `SELECT a.id,a.workspace_id,a.external_account_id,COALESCE(a.settings,'{}'),p.slug,p.protocol,a.category_epoch,clock_timestamp()`+
		categorySources+" AND a.id=$1 AND ($2 OR a.workspace_id=$3)", id, ws == uuid.Nil, ws).
		Scan(&a.ID, &a.WorkspaceID, &a.ExternalAccountID, &settings, &a.Provider.Slug, &a.Provider.Protocol, &a.Epoch, &a.Checked)
	if errors.Is(err, sql.ErrNoRows) {
		return a, apperr.ErrNotFound
	}
	a.Settings = settings
	return a, err
}

// readCapacity asks the provider. scan also lists S3 buckets, which report no
// total. Errors hold no provider text.
func readCapacity(ctx context.Context, a *app.Application, account capacityAccount, scan bool) (capacityReading, error) {
	ctx, cancel := context.WithTimeout(ctx, capacityTimeout)
	defer cancel()
	slug := account.Provider.Slug
	out := capacityReading{Identity: slug + ":" + account.ExternalAccountID, Kind: "none"}
	if slug == "onedrive" || slug == "dropbox" {
		return readProfileCapacity(ctx, a, account, out)
	}
	if account.Provider.Protocol == "s3_compatible" && !scan {
		return out, nil
	}
	conn, err := ConnectorRegistry(a).For(ctx, connectors.AccountInput{ID: account.ID, Settings: account.Settings}, account.Provider.Protocol, slug)
	if err != nil {
		return out, connectors.ErrPoolUnavailable
	}
	switch source := conn.(type) {
	case connectors.CapacitySource:
		g, err := source.Capacity(ctx)
		return capacityReading{Identity: g.Identity, Kind: g.Kind, Total: g.Total, Used: g.Used, Drive: g.Drive, Trash: g.Trash}, err
	case interface {
		Quota() (uint64, uint64, string, error)
	}:
		total, used, group, err := source.Quota()
		if err != nil {
			return out, connectors.ErrPoolUnavailable
		}
		size := int64(total)
		return capacityReading{Identity: "local:" + group, Kind: "filesystem", Total: &size, Used: int64(used)}, nil
	}
	if account.Provider.Protocol != "s3_compatible" {
		return out, connectors.ErrNotSupported
	}
	for {
		usage := capacityS3Usage.Get(account.ID.String()+account.Epoch.String(), conn)
		if usage.Unavailable {
			return out, connectors.ErrPoolUnavailable
		}
		if !usage.Pending {
			out.Used, out.Partial = usage.Used, usage.Partial
			return out, nil
		}
		select {
		case <-ctx.Done():
			return out, ctx.Err()
		case <-time.After(200 * time.Millisecond):
		}
	}
}

func readProfileCapacity(ctx context.Context, a *app.Application, account capacityAccount, out capacityReading) (capacityReading, error) {
	flow := ConnectorRegistry(a).Flow(account.Provider.Slug)
	if flow == nil || !flow.Configured() {
		return out, connectors.ErrPoolUnavailable
	}
	creds, err := a.OAuth.EnsureFresh(ctx, account.ID, account.Provider.Slug)
	if err != nil {
		return out, connectors.ErrPoolUnavailable
	}
	profile, err := flow.Profile(ctx, creds)
	if err != nil || profile.UsedBytes < 0 {
		return out, connectors.ErrPoolUnavailable
	}
	out.Kind, out.Used = "unlimited", profile.UsedBytes
	if profile.TotalBytes > 0 {
		out.Kind, out.Total = "personal", &profile.TotalBytes
	}
	return out, nil
}

// storeCapacity keeps the reading unless the account changed meanwhile or a
// newer reading exists.
func storeCapacity(ctx context.Context, db *sql.DB, a capacityAccount, r capacityReading) error {
	_, err := db.ExecContext(ctx, `WITH live AS (
 SELECT id FROM storage_accounts WHERE id=$1 AND category_epoch=$2 AND deleted_at IS NULL FOR SHARE
), state AS (
 INSERT INTO storage_capacity_accounts AS c(account_id,identity,kind,measured_at) SELECT id,$4,$5,$3::timestamptz FROM live
 ON CONFLICT(account_id) DO UPDATE SET identity=excluded.identity,kind=excluded.kind,measured_at=excluded.measured_at,failure=''
 WHERE c.measured_at IS NULL OR c.measured_at<=excluded.measured_at RETURNING account_id
)
INSERT INTO storage_capacity_samples(account_id,day,measured_at,total_bytes,used_bytes,drive_bytes,trash_bytes,partial)
SELECT account_id,($3::timestamptz AT TIME ZONE 'UTC')::date,$3::timestamptz,$6,$7,$8,$9,$10 FROM state
ON CONFLICT(account_id,day) DO UPDATE SET measured_at=excluded.measured_at,total_bytes=excluded.total_bytes,
 used_bytes=excluded.used_bytes,drive_bytes=excluded.drive_bytes,trash_bytes=excluded.trash_bytes,partial=excluded.partial`,
		a.ID, a.Epoch, a.Checked, r.Identity, r.Kind, r.Total, r.Used, r.Drive, r.Trash, r.Partial)
	return err
}

// claimCapacity picks due accounts, longest unmeasured first. Marking them
// before the provider call keeps parallel servers from repeating it.
func claimCapacity(ctx context.Context, db poolExec, ws uuid.UUID, ids []string, age, retry time.Duration) ([]uuid.UUID, error) {
	rows, err := db.QueryContext(ctx, `INSERT INTO storage_capacity_accounts AS c(account_id,attempted_at)
 SELECT id,now() FROM (SELECT a.id,s.measured_at FROM storage_accounts a JOIN providers p ON p.id=a.provider_id
  JOIN workspaces w ON w.id=a.workspace_id LEFT JOIN storage_capacity_accounts s ON s.account_id=a.id
  WHERE `+activeCategoryAccount+` AND w.deleted_at IS NULL AND ($1 OR a.workspace_id=$2) AND (cardinality($3::uuid[])=0 OR a.id=ANY($3::uuid[]))
  AND (s.account_id IS NULL OR s.attempted_at<now()-make_interval(secs=>$5) AND (s.measured_at IS NULL OR s.measured_at<now()-make_interval(secs=>$4)))
  ORDER BY s.measured_at NULLS FIRST,s.attempted_at NULLS FIRST,a.id LIMIT $6) due ORDER BY id
 ON CONFLICT(account_id) DO UPDATE SET attempted_at=excluded.attempted_at WHERE c.attempted_at<now()-make_interval(secs=>$5) RETURNING account_id`,
		ws == uuid.Nil, ws, ids, age.Seconds(), retry.Seconds(), capacityBatch)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		if err = rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

// measureCapacity stores a reading or the reason why there is none.
func measureCapacity(ctx context.Context, a *app.Application, id uuid.UUID) error {
	account, err := loadCapacityAccount(ctx, a.DB, uuid.Nil, id)
	if isNotFound(err) { // disconnected since it was picked
		return nil
	}
	if err != nil {
		return err
	}
	reading, err := readCapacity(ctx, a, account, true)
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err == nil {
		return storeCapacity(ctx, a.DB, account, reading)
	}
	failure := poolErrorStatus(err)
	if failure == "missing" {
		failure = "unavailable"
	}
	_, err = a.DB.ExecContext(ctx, `UPDATE storage_capacity_accounts c SET failure=$3 FROM storage_accounts a
 WHERE a.id=c.account_id AND a.id=$1 AND a.category_epoch=$2 AND (c.measured_at IS NULL OR c.measured_at<=$4)`, id, account.Epoch, failure, account.Checked)
	return err
}

func measureCapacities(ctx context.Context, a *app.Application, ids []uuid.UUID) {
	poolEach(len(ids), func(i int) {
		if err := measureCapacity(ctx, a, ids[i]); err != nil && ctx.Err() == nil {
			a.Logger.Warn("capacity measurement failed", "account", ids[i], "error", err)
		}
	})
}

func sampleCapacity(ctx context.Context, a *app.Application) {
	ids, err := claimCapacity(ctx, a.DB, uuid.Nil, []string{}, capacityEvery, capacityRetry)
	if err == nil {
		measureCapacities(ctx, a, ids)
		_, err = a.DB.ExecContext(ctx, `DELETE FROM storage_capacity_samples WHERE day<=(now() AT TIME ZONE 'UTC')::date-$1::int`, capacityDays)
	}
	if err == nil {
		_, err = a.DB.ExecContext(ctx, `DELETE FROM storage_capacity_holds WHERE coalesce(finished_at,expires_at)<now()-interval '1 day'`)
	}
	if err != nil && ctx.Err() == nil {
		a.Logger.Warn("capacity sampling failed", "error", err)
	}
}

// RegisterCapacitySampler measures due accounts while the server listens.
// shortcut: 50 accounts per 5 minutes covers 3600 accounts at 6 hours, raise the batch above that.
func RegisterCapacitySampler(r *fiber.App, a *app.Application) {
	ctx, cancel := context.WithCancel(context.Background())
	r.Hooks().OnListen(func(fiber.ListenData) error {
		go func() {
			ticker := time.NewTicker(5 * time.Minute)
			defer ticker.Stop()
			for {
				sampleCapacity(ctx, a)
				select {
				case <-ctx.Done():
					return
				case <-ticker.C:
				}
			}
		}()
		return nil
	})
	r.Hooks().OnPreShutdown(func() error { cancel(); return nil })
}
