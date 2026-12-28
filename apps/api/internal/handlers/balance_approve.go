package handlers

import (
	"context"
	"database/sql"
	"errors"
	"slices"

	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

var errBalanceLease = apperr.New(apperr.KindConflict, "This proposal is being submitted. Refresh to see its state.")

type balanceRun struct {
	ws, id, user, source, epoch, lease uuid.UUID
	identity                           string
}

type balanceStep struct {
	item                              uuid.UUID
	file, name, md5, identity, folder string
	size                              int64
	shared                            bool
	account                           uuid.NullUUID
	epoch                             uuid.UUID
	batch                             uuid.NullUUID
	version, reason                   string
}

// Approve submits the chosen files. The approver confirms once. A retry after
// an interruption repeats only unfinished files, under the first approver.
func (b *balanceHandler) Approve(c fiber.Ctx) error {
	ws, user, id, err := b.proposalScope(c)
	if err != nil {
		return err
	}
	var req struct {
		Items   []uuid.UUID `json:"item_ids"`
		Confirm bool        `json:"confirm"`
	}
	if err := balanceBody(c, &req); err != nil {
		return err
	}
	slices.SortFunc(req.Items, func(a, b uuid.UUID) int { return slices.Compare(a[:], b[:]) })
	req.Items = slices.Compact(req.Items)
	if !req.Confirm || len(req.Items) == 0 || len(req.Items) > 100 {
		return apperr.New(apperr.KindBadRequest, "Choose 1 to 100 files and confirm the move")
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Context()), balanceTimeout)
	defer cancel()
	run, err := b.claim(ctx, ws, user, id, req.Items)
	if err != nil {
		return err
	}
	err = b.submit(ctx, user, run)
	// Unfinished files stay in submitting and can be approved again.
	if _, e := b.pools.app.DB.ExecContext(context.WithoutCancel(ctx), `UPDATE balance_proposals SET lease_until='-infinity' WHERE id=$1 AND lease=$2`, id, run.lease); err == nil {
		err = e
	}
	if err != nil {
		return balanceError(err)
	}
	return b.answer(c, ws, id, fiber.StatusOK)
}

func (b *balanceHandler) claim(ctx context.Context, ws, user, id uuid.UUID, items []uuid.UUID) (balanceRun, error) {
	run := balanceRun{ws: ws, id: id, lease: uuid.New()}
	err := b.pools.tx(ctx, ws, user, func(tx *sql.Tx) error {
		var state string
		var expired, leased bool
		var decided uuid.NullUUID
		err := tx.QueryRowContext(ctx, `SELECT state,expires_at<=now(),lease_until>now(),decided_by,source_account_id,source_epoch,source_identity
 FROM balance_proposals WHERE id=$1 AND workspace_id=$2 FOR UPDATE`, id, ws).Scan(&state, &expired, &leased, &decided, &run.source, &run.epoch, &run.identity)
		switch {
		case errors.Is(err, sql.ErrNoRows):
			return apperr.ErrNotFound
		case err != nil:
			return err
		case leased:
			return errBalanceLease
		case state == "open" && !expired:
			run.user = user
			res, err := tx.ExecContext(ctx, `UPDATE balance_items SET state='submitting' WHERE proposal_id=$1 AND state='proposed' AND method='transfer'
 AND id IN (SELECT jsonb_array_elements_text($2::jsonb)::uuid)`, id, uuidJSON(items))
			if err != nil {
				return err
			}
			if n, err := res.RowsAffected(); err != nil || int(n) != len(items) {
				return errors.Join(err, apperr.New(apperr.KindBadRequest, "Choose only files of this proposal that use the transfer method"))
			}
			// Ownership files stay visible for the separate ownership step.
			if _, err := tx.ExecContext(ctx, `UPDATE balance_items SET state='skipped',reason='not_selected' WHERE proposal_id=$1 AND state='proposed' AND method='transfer'`, id); err != nil {
				return err
			}
		case state == "submitted":
			var left bool
			if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM balance_items WHERE proposal_id=$1 AND state='submitting')`, id).Scan(&left); err != nil {
				return err
			}
			if !left {
				return apperr.New(apperr.KindConflict, "This proposal was already submitted")
			}
			if !decided.Valid {
				return apperr.New(apperr.KindConflict, "The person who approved this proposal no longer exists. Create a new one.")
			}
			// Jobs are idempotent per approver.
			run.user = decided.UUID
		default:
			return apperr.New(apperr.KindConflict, "This proposal has expired or was dismissed. Create a new one.")
		}
		_, err = tx.ExecContext(ctx, `UPDATE balance_proposals SET state='submitted',decided_by=$2,decided_at=COALESCE(decided_at,now()),lease=$3,lease_until=now()+interval '3 minutes' WHERE id=$1`, id, run.user, run.lease)
		return err
	})
	return run, err
}

// write updates the run's rows only while the caller keeps the role and lease.
func (b *balanceHandler) write(ctx context.Context, caller uuid.UUID, run balanceRun, fn func(*sql.Tx) error) error {
	return b.pools.tx(ctx, run.ws, caller, func(tx *sql.Tx) error {
		var held bool
		if err := tx.QueryRowContext(ctx, `SELECT lease=$2 AND lease_until>now() FROM balance_proposals WHERE id=$1 FOR UPDATE`, run.id, run.lease).Scan(&held); err != nil {
			return err
		}
		if !held {
			return errBalanceLease
		}
		return fn(tx)
	})
}

func (b *balanceHandler) steps(ctx context.Context, proposal uuid.UUID) ([]balanceStep, error) {
	rows, err := b.pools.app.DB.QueryContext(ctx, `SELECT id,file_id,name,md5,destination_identity,folder_id,size_bytes,shared,destination_account_id,destination_epoch,batch_id,version
 FROM balance_items WHERE proposal_id=$1 AND state='submitting' ORDER BY id`, proposal)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []balanceStep
	for rows.Next() {
		var s balanceStep
		if err := rows.Scan(&s.item, &s.file, &s.name, &s.md5, &s.identity, &s.folder, &s.size, &s.shared, &s.account, &s.epoch, &s.batch, &s.version); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

func (b *balanceHandler) submit(ctx context.Context, caller uuid.UUID, run balanceRun) error {
	steps, err := b.steps(ctx, run.id)
	if err != nil {
		return err
	}
	fresh := slices.DeleteFunc(slices.Clone(steps), func(s balanceStep) bool { return s.batch.Valid })
	if len(fresh) > 0 {
		if err := b.recheck(ctx, run, fresh); err != nil {
			return err
		}
		err := b.write(ctx, caller, run, func(tx *sql.Tx) error {
			batches := map[string]uuid.UUID{}
			for _, s := range fresh {
				if s.reason != "" {
					state := "skipped"
					if s.reason == "retry" {
						state = "submitting"
					}
					if _, err := tx.ExecContext(ctx, `UPDATE balance_items SET state=$2,reason=$3 WHERE id=$1`, s.item, state, s.reason); err != nil {
						return err
					}
					continue
				}
				key := s.account.UUID.String() + "/" + s.folder
				if batches[key] == uuid.Nil {
					batches[key] = uuid.New()
				}
				if _, err := tx.ExecContext(ctx, `UPDATE balance_items SET batch_id=$2,version=$3,reason='' WHERE id=$1`, s.item, batches[key], s.version); err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil {
			return err
		}
		if steps, err = b.steps(ctx, run.id); err != nil {
			return err
		}
	}
	jobs := map[uuid.UUID]*balanceBatch{}
	var order []uuid.UUID
	for _, s := range steps {
		if !s.batch.Valid {
			continue
		}
		j := jobs[s.batch.UUID]
		if j == nil {
			j = &balanceBatch{Key: s.batch.UUID, Workspace: run.ws, User: run.user, Source: run.source, Destination: s.account.UUID, Folder: s.folder}
			jobs[j.Key], order = j, append(order, j.Key)
		}
		j.Items, j.Bytes = append(j.Items, balanceBatchItem{s.file, s.name, s.version}), j.Bytes+s.size
	}
	for _, key := range order {
		// Prove role and lease again right before each job.
		if err := b.write(ctx, caller, run, func(*sql.Tx) error { return nil }); err != nil {
			return err
		}
		job, err := b.link.Submit(ctx, *jobs[key])
		state, reason := "submitted", ""
		if err != nil {
			state, reason = "submitting", "retry"
			// Only a clear refusal ends the files. Anything else may have
			// created the job, and the same key finds it again.
			if code, _ := apperr.From(err); code == fiber.StatusBadRequest || code == fiber.StatusForbidden || code == fiber.StatusNotFound || code == fiber.StatusConflict || code == fiber.StatusUnprocessableEntity {
				state, reason = "skipped", "rejected"
			}
		}
		if err := b.write(ctx, caller, run, func(tx *sql.Tx) error {
			_, err := tx.ExecContext(ctx, `UPDATE balance_items SET state=$2,reason=$3,job_id=$4 WHERE batch_id=$1 AND state='submitting'`, key, state, reason, uuid.NullUUID{UUID: job, Valid: err == nil && job != uuid.Nil})
			return err
		}); err != nil {
			return err
		}
	}
	return nil
}

// recheck compares each file and destination with what was proposed and sets
// step.version, or step.reason when the file must not move.
func (b *balanceHandler) recheck(ctx context.Context, run balanceRun, steps []balanceStep) error {
	accounts, err := b.pools.accounts(ctx, run.ws)
	if err != nil {
		return err
	}
	find := func(id, epoch uuid.UUID) *poolAccount {
		if i := slices.IndexFunc(accounts, func(a poolAccount) bool { return a.ID == id && a.Epoch == epoch }); i >= 0 {
			return &accounts[i]
		}
		return nil
	}
	fail := func(reason string) {
		for i := range steps {
			steps[i].reason = reason
		}
	}
	from := find(run.source, run.epoch)
	if from == nil {
		fail("source_changed")
		return nil
	}
	source, err := b.open(ctx, *from)
	if err != nil {
		return err
	}
	id, _, err := source.BalanceAccount(ctx)
	if err != nil {
		return err
	}
	if id.PermissionID != run.identity {
		fail("source_changed")
		return nil
	}
	poolEach(len(steps), func(i int) {
		s := &steps[i]
		f, err := source.BalanceFile(ctx, s.file)
		switch {
		case err != nil:
			s.reason = balanceReason(err)
		case !balanceMovable(f, run.identity) || f.Size != s.size || f.MD5 != s.md5 || f.Name != s.name || f.Shared != s.shared || s.folder != "" && s.folder != f.ParentID:
			s.reason = "changed"
		case !f.CanCopy || !f.CanTrash:
			s.reason = "denied"
		default:
			version, md5, size, err := b.link.Version(ctx, *from, s.file)
			if err != nil {
				s.reason = balanceReason(err)
			} else if md5 != s.md5 || size != s.size || version == "" {
				s.reason = "changed"
			} else {
				s.version = version
			}
		}
	})
	type room struct {
		reason string
		left   int64
		source connectors.GoogleBalanceSource
	}
	rooms, folders := map[uuid.UUID]*room{}, map[string]string{}
	for i := range steps {
		s := &steps[i]
		if s.reason != "" {
			continue
		}
		r := rooms[s.account.UUID]
		if r == nil {
			r = &room{}
			rooms[s.account.UUID] = r
			r.source, r.left, r.reason = b.destination(ctx, run, find(s.account.UUID, s.epoch), s.identity)
		}
		if s.reason = r.reason; s.reason != "" {
			continue
		}
		if s.folder != "" {
			key := s.account.UUID.String() + "/" + s.folder
			reason, known := folders[key]
			if !known {
				if ok, err := r.source.BalanceFolder(ctx, s.folder); err != nil {
					reason = balanceReason(err)
				} else if !ok {
					reason = "denied"
				}
				folders[key] = reason
			}
			if s.reason = reason; reason != "" {
				continue
			}
		}
		if r.left < s.size {
			s.reason = "no_space"
			continue
		}
		r.left -= s.size
	}
	return ctx.Err()
}

func (b *balanceHandler) destination(ctx context.Context, run balanceRun, a *poolAccount, identity string) (connectors.GoogleBalanceSource, int64, string) {
	if a == nil || identity == run.identity {
		return nil, 0, "destination_changed"
	}
	room, err := b.link.Room(ctx, run.ws, a.ID)
	if err != nil {
		return nil, 0, balanceReason(err)
	}
	if !room.Known || room.Identity != identity {
		return nil, 0, "destination_changed"
	}
	pending, err := pendingOffers(ctx, b.pools.app.DB, identity)
	if err != nil {
		return nil, 0, "retry"
	}
	source, err := b.open(ctx, *a)
	if err != nil {
		return nil, 0, balanceReason(err)
	}
	return source, room.Available - pending, ""
}

// balanceReason keeps an unclear failure retryable.
func balanceReason(err error) string {
	if status := poolErrorStatus(err); status == "denied" || status == "missing" {
		return status
	}
	return "retry"
}
