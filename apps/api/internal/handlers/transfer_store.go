package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

type transferCenter struct {
	app    *app.Application
	db     *sql.DB
	engine transferEngine
	holds  transferHolds
	// connect is replaced by tests.
	connect func(context.Context, accountWithProvider) (connectors.Connector, error)
	retry   func(attempt int, reason string) time.Duration
}

const transferLease = 90 * time.Second

var errTransferPlan = apperr.New(apperr.KindConflict, "The plan changed. Review it again.")

func newTransferCenter(a *app.Application) (*transferCenter, error) {
	if newTransferEngine == nil || newTransferHolds == nil {
		return nil, fiberUnavailable
	}
	return &transferCenter{app: a, db: a.DB, engine: newTransferEngine(a), holds: newTransferHolds(a), retry: transferRetry,
		connect: func(ctx context.Context, account accountWithProvider) (connectors.Connector, error) {
			return freshTransferConnector(ctx, a.Connectors, account)
		}}, nil
}

// freshTransferConnector never uses credentials cached before a rotation on
// another replica. The OAuth refresh manager stays shared.
func freshTransferConnector(ctx context.Context, r *connectors.Registry, a accountWithProvider) (connectors.Connector, error) {
	fresh := connectors.Registry{
		GoogleClientID: r.GoogleClientID, GoogleClientSecret: r.GoogleClientSecret, AuthBaseURL: r.AuthBaseURL,
		StagingDir: r.StagingDir, AllowPrivateEndpoints: r.AllowPrivateEndpoints, Credentials: r.Credentials, Tokens: r.Tokens,
	}
	if a.Provider.Protocol == "oauth2_cloud" && r.Tokens != nil {
		credentials, err := r.Tokens.FreshFromVault(ctx, a.ID, a.Provider.Slug)
		if err != nil {
			return nil, err
		}
		fresh.Credentials = func(context.Context, uuid.UUID) ([]byte, error) { return json.Marshal(credentials) }
	}
	return fresh.For(ctx, connectors.AccountInput{ID: a.ID, Settings: a.Settings}, a.Provider.Protocol, a.Provider.Slug)
}

// endpoint opens an active account. A given epoch must still be current.
func (t *transferCenter) endpoint(ctx context.Context, ws uuid.UUID, id *uuid.UUID, epoch uuid.UUID) (transferEndpoint, error) {
	var ep transferEndpoint
	if id == nil {
		return ep, errTransferAccount
	}
	a := &ep.Account
	var settings []byte
	err := t.db.QueryRowContext(ctx, `SELECT a.id,a.organization_id,a.workspace_id,a.provider_id,a.external_account_id,a.display_name,a.account_email,
 COALESCE(a.settings,'{}'),p.slug,p.protocol,a.category_epoch `+categorySources+` AND a.workspace_id=$1 AND a.id=$2`, ws, *id).Scan(
		&a.ID, &a.OrganizationID, &a.WorkspaceID, &a.ProviderID, &a.ExternalAccountID, &a.DisplayName, &a.AccountEmail, &settings, &a.Provider.Slug, &a.Provider.Protocol, &ep.Epoch)
	if errors.Is(err, sql.ErrNoRows) {
		if epoch == uuid.Nil {
			return ep, apperr.ErrNotFound
		}
		return ep, errTransferAccount
	}
	if err != nil {
		return ep, err
	}
	if epoch != uuid.Nil && ep.Epoch != epoch {
		return ep, errTransferAccount
	}
	a.Settings = settings
	if a.Provider.Slug != "google_drive" && a.Provider.Protocol != "s3_compatible" {
		return ep, apperr.New(apperr.KindBadRequest, "Transfers support Google Drive and S3-compatible storage only.")
	}
	ep.Conn, err = t.connect(ctx, *a)
	return ep, err
}

func (t *transferCenter) job(ctx context.Context, ws, id uuid.UUID) (*TransferJob, error) {
	j, err := scanTransferJob(t.db.QueryRowContext(ctx, transferJobSelect+"WHERE j.workspace_id=$1 AND j.id=$2", ws, id))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, apperr.ErrNotFound
	}
	return j, err
}

// tx runs fn while the user is, and stays, an organization owner or admin.
func (t *transferCenter) tx(ctx context.Context, ws, user uuid.UUID, fn func(*sql.Tx) error) error {
	tx, err := t.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = poolGuard(ctx, tx, ws, user); err != nil {
		return err
	}
	if err = fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

// lockTransfer serializes user actions on one job.
func lockTransfer(ctx context.Context, tx *sql.Tx, ws, id uuid.UUID) (*TransferJob, error) {
	var found uuid.UUID
	err := tx.QueryRowContext(ctx, `SELECT id FROM storage_transfer_jobs WHERE id=$1 AND workspace_id=$2 FOR UPDATE`, id, ws).Scan(&found)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, apperr.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return scanTransferJob(tx.QueryRowContext(ctx, transferJobSelect+"WHERE j.id=$1", id))
}

// settleTransferPlan derives what will run from the chosen actions: nothing
// below a skipped folder, and no old conflicts below a newly made one.
func settleTransferPlan(ctx context.Context, tx *sql.Tx, job uuid.UUID) error {
	_, err := tx.ExecContext(ctx, `WITH RECURSIVE t AS (
 SELECT id,unsupported<>'' OR action='skip' AS off,false AS parent_off,false AS moot,
  conflict='folder' AND action IN ('merge','ask') AS lands
 FROM storage_transfer_items WHERE job_id=$1 AND parent_id IS NULL
 UNION ALL
 SELECT i.id,t.off OR i.unsupported<>'' OR (i.action='skip' AND (t.lands OR i.conflict='duplicate')),t.off,NOT t.lands,
  t.lands AND i.conflict='folder' AND i.action IN ('merge','ask')
 FROM storage_transfer_items i JOIN t ON i.parent_id=t.id)
 UPDATE storage_transfer_items i SET moot=t.moot,status=CASE WHEN t.off THEN 'skipped' ELSE 'pending' END,
  reason=CASE WHEN i.unsupported<>'' THEN i.unsupported WHEN t.parent_off THEN 'parent' ELSE '' END
 FROM t WHERE i.id=t.id`, job)
	return err
}

// authorize rechecks, from the database, everything that allowed this job to
// run. It is called before every provider write.
func (t *transferCenter) authorize(ctx context.Context, j *TransferJob) error {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	var held, role, accounts bool
	err := t.db.QueryRowContext(ctx, `SELECT j.status=$3 AND j.lease=$2 AND j.lease_until>now(),
 EXISTS(SELECT FROM workspaces w JOIN organization_members m ON m.organization_id=w.organization_id
  WHERE w.id=j.workspace_id AND w.deleted_at IS NULL AND m.user_id=j.user_id AND m.role IN ('owner','admin')),
 EXISTS(SELECT `+categorySources+` AND a.workspace_id=j.workspace_id AND a.id=j.source_account_id AND a.category_epoch=j.source_epoch)
 AND (j.operation='restore' OR EXISTS(SELECT `+categorySources+` AND a.workspace_id=j.workspace_id AND a.id=j.dest_account_id AND a.category_epoch=j.dest_epoch)
  OR EXISTS(SELECT FROM virtual_pools p WHERE p.id=j.dest_virtual_pool_id AND p.workspace_id=j.workspace_id)
  OR EXISTS(SELECT FROM storage_pools p WHERE p.id=j.dest_shared_pool_id AND p.workspace_id=j.workspace_id))
 FROM storage_transfer_jobs j WHERE j.id=$1`, j.ID, j.lease, j.Status).Scan(&held, &role, &accounts)
	switch {
	case errors.Is(err, sql.ErrNoRows), err == nil && !held:
		return errTransferStopped
	case err != nil:
		return err
	case !role:
		return errTransferRole
	case !accounts:
		return errTransferAccount
	}
	return nil
}

// update changes one item while this worker still owns the job. A paused or
// canceled job may still record what already happened at the provider.
func (t *transferCenter) update(ctx context.Context, j *TransferJob, item int64, set string, args ...any) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	res, err := t.db.ExecContext(ctx, `UPDATE storage_transfer_items SET `+set+` WHERE id=$1 AND job_id=$2
 AND EXISTS(SELECT FROM storage_transfer_jobs WHERE id=$2 AND lease=$3 FOR SHARE)`, append([]any{item, j.ID, j.lease}, args...)...)
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil || n != 1 {
		return errors.Join(errTransferStopped, err)
	}
	return nil
}

func transferRetry(attempt int, reason string) time.Duration {
	base := 5 * time.Second
	if reason == "quota" {
		base = time.Minute
	}
	return min(30*time.Minute, base<<min(attempt, 9))
}
