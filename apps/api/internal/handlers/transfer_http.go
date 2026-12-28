package handlers

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type transferCall struct {
	*transferCenter
	ctx      context.Context
	ws, user uuid.UUID
}

// RegisterTransfer mounts the Transfer Center. See contract-transfer.md.
func (h *s3GatewayHandler) RegisterTransfer(v1 fiber.Router, auth fiber.Handler) {
	const base = "/workspaces/:wsId/manager/transfers"
	handle := func(fn func(fiber.Ctx, transferCall) error) fiber.Handler {
		return func(c fiber.Ctx) error {
			c.Set("Cache-Control", "private, no-store")
			user, err := currentUser(c)
			if err != nil {
				return err
			}
			ws, err := pathID(c, "wsId", "Invalid workspace id")
			if err != nil {
				return err
			}
			if _, err = h.authorizeWorkspace(c, ws, user); err != nil {
				return err
			}
			t, err := newTransferCenter(h.app)
			if err != nil {
				return err
			}
			ctx, cancel := context.WithTimeout(c.Context(), 40*time.Second)
			defer cancel()
			return fn(c, transferCall{t, ctx, ws, user})
		}
	}
	v1.Post(base, auth, handle(createTransfer))
	v1.Get(base, auth, handle(listTransfers))
	v1.Get(base+"/browse", auth, handle(browseTransfer))
	v1.Post(base+"/compare", auth, handle(compareTransfer))
	v1.Get(base+"/:jobId", auth, handle(func(c fiber.Ctx, t transferCall) error { return t.reply(c, 200) }))
	v1.Get(base+"/:jobId/items", auth, handle(listTransferItems))
	v1.Patch(base+"/:jobId", auth, handle(limitTransfer))
	v1.Post(base+"/:jobId/resolve", auth, handle(resolveTransfer))
	v1.Post(base+"/:jobId/approve", auth, handle(approveTransfer))
	v1.Post(base+"/:jobId/force-move", auth, handle(forceTransfer))
	v1.Post(base+"/:jobId/undo", auth, handle(undoTransfer))
	for _, action := range []string{"pause", "resume", "cancel", "retry"} {
		v1.Post(base+"/:jobId/"+action, auth, handle(func(c fiber.Ctx, t transferCall) error {
			return t.change(c, action, func(tx *sql.Tx, j *TransferJob) error { return t.act(tx, j, action) })
		}))
	}
}

func transferBody(c fiber.Ctx, limit int, out any) error {
	if len(c.Body()) > limit || json.Unmarshal(c.Body(), out) != nil {
		return apperr.New(apperr.KindBadRequest, "Invalid transfer request")
	}
	return nil
}

func (t transferCall) reply(c fiber.Ctx, status int) error {
	id, err := pathID(c, "jobId", "Invalid transfer id")
	if err != nil {
		return err
	}
	j, err := t.job(t.ctx, t.ws, id)
	if err != nil {
		return err
	}
	return dtos.Response(c, status, j, nil, "")
}

func createTransfer(c fiber.Ctx, t transferCall) error {
	var in struct {
		Key            uuid.UUID      `json:"idempotency_key"`
		Operation      string         `json:"operation"`
		Source         uuid.UUID      `json:"source_account_id"`
		Items          []TransferItem `json:"items"`
		FileConflict   string         `json:"file_conflict"`
		FolderConflict string         `json:"folder_conflict"`
		BandwidthBPS   *int64         `json:"bandwidth_bps"`
		Destination    struct {
			Account uuid.UUID `json:"account_id"`
			ID      string    `json:"id"`
			Key     string    `json:"key"`
		} `json:"destination"`
	}
	if err := transferBody(c, 512<<10, &in); err != nil {
		return err
	}
	id, created, err := t.submit(t.ctx, TransferSubmission{Workspace: t.ws, User: t.user, Key: in.Key, Origin: "manual", Operation: in.Operation, Source: in.Source,
		Items: in.Items, Destination: in.Destination.Account, Parent: TransferItem{ID: in.Destination.ID, Key: in.Destination.Key, Folder: true},
		FileConflict: in.FileConflict, FolderConflict: in.FolderConflict, BandwidthBPS: in.BandwidthBPS})
	if err != nil {
		return err
	}
	j, err := t.job(t.ctx, t.ws, id)
	if err != nil {
		return err
	}
	status := fiber.StatusOK
	if created {
		status = fiber.StatusCreated
	}
	return dtos.Response(c, status, j, nil, "")
}

func transferPaging(c fiber.Ctx, fallback, most int) (limit int, cursor string, err error) {
	limit = fallback
	if raw := c.Query("limit"); raw != "" {
		if limit, err = strconv.Atoi(raw); err != nil || limit < 1 || limit > most {
			return 0, "", apperr.New(apperr.KindBadRequest, "Invalid limit")
		}
	}
	raw, err := base64.RawURLEncoding.DecodeString(c.Query("cursor"))
	if err != nil {
		return 0, "", apperr.New(apperr.KindBadRequest, "Invalid cursor")
	}
	return limit, string(raw), nil
}

func transferCursor(s string) string { return base64.RawURLEncoding.EncodeToString([]byte(s)) }

func listTransfers(c fiber.Ctx, t transferCall) error {
	limit, cursor, err := transferPaging(c, 20, 100)
	if err != nil {
		return err
	}
	before := uuid.Max
	if cursor != "" {
		if before, err = uuid.Parse(cursor); err != nil {
			return apperr.New(apperr.KindBadRequest, "Invalid cursor")
		}
	}
	rows, err := t.db.QueryContext(t.ctx, transferJobSelect+`WHERE j.workspace_id=$1 AND j.id<$2 AND j.operation<>'restore'
 AND ($3='' OR $3='active' AND j.finished_at IS NULL OR $3='finished' AND j.finished_at IS NOT NULL OR j.status=$3)
 AND ($5='' OR strpos(lower(j.source_name),lower($5))>0 OR strpos(lower(j.dest_name),lower($5))>0
 OR EXISTS (SELECT 1 FROM storage_transfer_items i WHERE i.job_id=j.id AND strpos(lower(i.path),lower($5))>0))
 ORDER BY j.id DESC LIMIT $4`, t.ws, before, c.Query("status"), limit+1, strings.TrimSpace(c.Query("q")))
	jobs, err := collectTransfers(rows, err, scanTransferJob)
	if err != nil {
		return err
	}
	next := ""
	if len(jobs) > limit {
		jobs = jobs[:limit]
		next = transferCursor(jobs[limit-1].ID.String())
	}
	return dtos.OK(c, fiber.Map{"jobs": jobs, "next": next})
}

var transferFilters = map[string]string{
	"": "true", "all": "true", "conflicts": "i.conflict<>'' AND (NOT i.moot OR i.conflict='duplicate')", "unsupported": "i.unsupported<>''",
	"failed": "i.status='failed'", "skipped": "i.status='skipped'", "done": "i.status='done'",
	"undo_available": "j.operation='move' AND i.proof<>''", "restored": "i.restored_at IS NOT NULL", "undo_failed": "i.restored_at IS NULL AND u.status='failed'",
}

func listTransferItems(c fiber.Ctx, t transferCall) error {
	id, err := pathID(c, "jobId", "Invalid transfer id")
	if err != nil {
		return err
	}
	limit, cursor, err := transferPaging(c, 50, 200)
	if err != nil {
		return err
	}
	filter, ok := transferFilters[c.Query("filter")]
	after := int64(0)
	if cursor != "" {
		after, err = strconv.ParseInt(cursor, 10, 64)
	}
	if !ok || err != nil {
		return apperr.New(apperr.KindBadRequest, "Invalid filter or cursor")
	}
	if _, err = t.job(t.ctx, t.ws, id); err != nil {
		return err
	}
	rows, err := t.db.QueryContext(t.ctx, transferItemSelect+`WHERE i.job_id=$1 AND i.id>$2 AND `+filter+` ORDER BY i.id LIMIT $3`, id, after, limit+1)
	items, err := collectTransfers(rows, err, scanTransferItem)
	if err != nil {
		return err
	}
	next := ""
	if len(items) > limit {
		items = items[:limit]
		next = transferCursor(strconv.FormatInt(items[limit-1].ID, 10))
	}
	return dtos.OK(c, fiber.Map{"items": items, "next": next})
}

// change runs one user action on the locked job if the job allows it now.
func (t transferCall) change(c fiber.Ctx, action string, fn func(*sql.Tx, *TransferJob) error) error {
	id, err := pathID(c, "jobId", "Invalid transfer id")
	if err != nil {
		return err
	}
	err = t.tx(t.ctx, t.ws, t.user, func(tx *sql.Tx) error {
		j, err := lockTransfer(t.ctx, tx, t.ws, id)
		if err != nil {
			return err
		}
		if action != "" && !strings.Contains(" "+strings.Join(j.Actions, " ")+" ", " "+action+" ") {
			return apperr.New(apperr.KindConflict, "This transfer cannot do that in its current state.")
		}
		return fn(tx, j)
	})
	if err != nil {
		return err
	}
	return t.reply(c, 200)
}

func limitTransfer(c fiber.Ctx, t transferCall) error {
	var in struct {
		BPS json.RawMessage `json:"bandwidth_bps"`
	}
	var bps *int64
	if err := transferBody(c, 1024, &in); err != nil {
		return err
	}
	if len(in.BPS) == 0 || json.Unmarshal(in.BPS, &bps) != nil || !validBandwidth(bps) {
		return apperr.New(apperr.KindBadRequest, "Bandwidth must be between 64 KiB/s and 1 GiB/s")
	}
	return t.change(c, "", func(tx *sql.Tx, j *TransferJob) error {
		if j.FinishedAt != nil || j.Status == "canceled" {
			return apperr.New(apperr.KindConflict, "This transfer has ended.")
		}
		_, err := tx.ExecContext(t.ctx, `UPDATE storage_transfer_jobs SET bandwidth_bps=$2 WHERE id=$1`, j.ID, bps)
		return err
	})
}

func approveTransfer(c fiber.Ctx, t transferCall) error {
	var in struct {
		Plan    string `json:"plan"`
		Confirm bool   `json:"confirm_move"`
		Force   bool   `json:"confirm_force_move"`
	}
	if err := transferBody(c, 1024, &in); err != nil {
		return err
	}
	return t.change(c, "approve", func(tx *sql.Tx, j *TransferJob) error {
		if in.Plan != j.Plan {
			return errTransferPlan
		}
		if j.move() && !in.Confirm {
			return apperr.New(apperr.KindBadRequest, "Confirm that the source files go to Trash after they are verified.")
		}
		if j.ForceMove && !in.Force {
			return apperr.New(apperr.KindBadRequest, "Confirm that other people and sharing links lose access to the shared files.")
		}
		_, err := tx.ExecContext(t.ctx, `UPDATE storage_transfer_jobs SET status='queued',reason='',user_id=$2,approved_by=$2,attempts=0,next_at='-infinity',updated_at=now(),
 force_confirmed_by=CASE WHEN force_move THEN $2::uuid END,force_confirmed_at=CASE WHEN force_move THEN now() END,force_confirmed_plan=CASE WHEN force_move THEN plan END WHERE id=$1`, j.ID, t.user)
		return err
	})
}

// forceTransfer includes or excludes owned shared files. It only rescans: the
// new plan still needs an approval that confirms the loss of access.
func forceTransfer(c fiber.Ctx, t transferCall) error {
	var in struct {
		Plan  string `json:"plan"`
		Force *bool  `json:"force_move"`
	}
	if err := transferBody(c, 1024, &in); err != nil {
		return err
	}
	if in.Force == nil {
		return apperr.New(apperr.KindBadRequest, "Invalid transfer request")
	}
	return t.change(c, "", func(tx *sql.Tx, j *TransferJob) error {
		switch {
		case j.Status != "review" || !j.move() || j.Origin != "manual":
			return apperr.New(apperr.KindConflict, "This transfer cannot do that in its current state.")
		case in.Plan != j.Plan:
			return errTransferPlan
		case *in.Force == j.ForceMove:
			return nil
		case *in.Force && j.ForceEligible == 0:
			return apperr.New(apperr.KindConflict, "This transfer has no shared files that you own.")
		}
		if _, err := tx.ExecContext(t.ctx, `DELETE FROM storage_transfer_items WHERE job_id=$1`, j.ID); err != nil {
			return err
		}
		// A negative plan keeps its number, so an old plan name never returns.
		// Without its lease, the scan that just ended cannot settle the new one.
		_, err := tx.ExecContext(t.ctx, `UPDATE storage_transfer_jobs SET force_move=$2,status='scanning',plan=-plan,user_id=$3,auto_approve=false,
 reason='',attempts=0,next_at='-infinity',lease=NULL,lease_until='-infinity',updated_at=now() WHERE id=$1`, j.ID, *in.Force, t.user)
		return err
	})
}

func (t transferCall) act(tx *sql.Tx, j *TransferJob, action string) error {
	exec := func(query string, args ...any) error {
		_, err := tx.ExecContext(t.ctx, query, append([]any{j.ID}, args...)...)
		return err
	}
	switch action {
	case "pause":
		return exec(`UPDATE storage_transfer_jobs SET status='paused' WHERE id=$1`)
	case "cancel":
		// The worker closes open uploads and then sets finished_at.
		return exec(`UPDATE storage_transfer_jobs SET status='canceled',reason='',next_at='-infinity' WHERE id=$1`)
	}
	// The person who continues the job is the one whose role is rechecked.
	if err := exec(`UPDATE storage_transfer_jobs SET status=CASE WHEN plan<=0 THEN 'scanning' ELSE 'queued' END,reason='',user_id=$2,
 approved_by=CASE WHEN plan<=0 THEN NULL ELSE $2::uuid END,auto_approve=auto_approve AND user_id=$2,attempts=0,next_at='-infinity',finished_at=NULL WHERE id=$1`, t.user); err != nil || action == "resume" {
		return err
	}
	// Consent to cut people off covers the reviewed version only.
	if err := exec(`UPDATE storage_transfer_items SET status=CASE WHEN created THEN 'verified' ELSE 'pending' END,reason='',attempts=0,next_at='-infinity',
 version=CASE WHEN created OR folder OR shared_with<>'' THEN version ELSE '' END WHERE job_id=$1 AND status='failed'`); err != nil {
		return err
	}
	return exec(`UPDATE storage_transfer_items SET status='verified',reason='' WHERE job_id=$1 AND folder AND created AND reason='not_empty'`)
}

func resolveTransfer(c fiber.Ctx, t transferCall) error {
	var in struct {
		Plan  string `json:"plan"`
		Items []struct {
			ID     int64  `json:"id"`
			Action string `json:"action"`
			Name   string `json:"name"`
		} `json:"items"`
	}
	if err := transferBody(c, 512<<10, &in); err != nil {
		return err
	}
	if len(in.Items) == 0 || len(in.Items) > 200 {
		return apperr.New(apperr.KindBadRequest, "Choose between 1 and 200 conflicts")
	}
	return t.change(c, "resolve", func(tx *sql.Tx, j *TransferJob) error {
		if in.Plan != j.Plan {
			return errTransferPlan
		}
		for _, r := range in.Items {
			if r.Action != "skip" && r.Action != "rename" && r.Action != "merge" || r.Name != "" && (r.Action != "rename" || len(r.Name) > 255 || strings.Contains(r.Name, "/") || !validDrivePath(r.Name)) {
				return apperr.New(apperr.KindBadRequest, "Invalid conflict choice")
			}
			var done, taken bool
			err := tx.QueryRowContext(t.ctx, `UPDATE storage_transfer_items i SET action=$3,target_name=CASE WHEN $4='' THEN target_name ELSE $4 END
 WHERE id=$1 AND job_id=$2 AND conflict<>'' AND unsupported='' AND ($3<>'merge' OR conflict='folder')
 RETURNING true,$4<>'' AND EXISTS(SELECT FROM storage_transfer_items o WHERE o.job_id=$2 AND o.id<>i.id AND o.parent_id IS NOT DISTINCT FROM i.parent_id AND $4 IN (o.name,o.target_name))`,
				r.ID, j.ID, r.Action, r.Name).Scan(&done, &taken)
			if errors.Is(err, sql.ErrNoRows) {
				return apperr.New(apperr.KindBadRequest, "This choice is not possible for the item")
			}
			if err != nil {
				return err
			}
			if taken {
				return apperr.New(apperr.KindConflict, "Another item in this transfer uses that name.")
			}
		}
		if err := settleTransferPlan(t.ctx, tx, j.ID); err != nil {
			return err
		}
		_, err := tx.ExecContext(t.ctx, `UPDATE storage_transfer_jobs SET plan=plan+1 WHERE id=$1`, j.ID)
		return err
	})
}
