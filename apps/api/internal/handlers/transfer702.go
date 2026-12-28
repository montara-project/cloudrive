package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"sync"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type transfer702Input struct {
	Target      uuid.UUID `json:"target"`
	Key         string    `json:"key"`
	ID          string    `json:"id"`
	Destination string    `json:"destination"`
	Folder      bool      `json:"folder"`
	Move        bool      `json:"move"`
	Confirm     string    `json:"confirm"`
}

func (in transfer702Input) valid(account uuid.UUID) bool {
	return in.Target != uuid.Nil && in.Target != account && len(in.Key) <= 1024 && len(in.Destination) <= 1024 && len(in.ID) <= 256 && validDrivePath(in.Key) && (in.Destination == "" || validDrivePath(in.Destination)) && (!in.Move || in.Confirm == in.Key)
}

type transfer702Status struct {
	Job     uuid.UUID `json:"job"`
	State   string    `json:"state"`
	Current string    `json:"current"`
	Bytes   int64     `json:"bytes"`
	Total   int64     `json:"total"`
	Index   int       `json:"index"`
	Count   int       `json:"count"`
	Message string    `json:"message,omitempty"`
}
type transfer702Owner struct{ user, ws, account uuid.UUID }
type transfer702Job struct {
	owner  transfer702Owner
	cancel context.CancelFunc
	status transfer702Status
}

var transfers702 = struct {
	sync.Mutex
	jobs map[uuid.UUID]*transfer702Job
}{jobs: make(map[uuid.UUID]*transfer702Job)}

func transfer702Result(err error) (string, string) {
	switch {
	case err == nil:
		return "done", "Verified"
	case errors.Is(err, context.Canceled):
		return "cancelled", "Cancelled. Check both locations for partial changes."
	case errors.Is(err, connectors.ErrTransferNative):
		return "failed", "Export native Google files first. Shortcuts cannot be transferred."
	case errors.Is(err, connectors.ErrCollision), errors.Is(err, fs.ErrExist):
		return "failed", "Name exists or is ambiguous. Choose another location."
	case errors.Is(err, connectors.ErrTransferChanged):
		return "failed", "Identity or content could not be verified."
	case errors.Is(err, connectors.ErrTransferLimit):
		return "failed", "Unsupported path or transfer limit exceeded (500 entries, 32 levels, 64 MiB per Local file)."
	case errors.Is(err, connectors.ErrVirtualBlob):
		return "failed", transferMessages["pool_file"]
	case errors.Is(err, connectors.ErrDenied):
		return "failed", "Access denied or account changed."
	case errors.Is(err, connectors.ErrNotSupported):
		return "failed", "This provider does not support this operation."
	default:
		return "failed", "Transfer incomplete. Check both locations before trying again."
	}
}
func (j *transfer702Job) progress(key string, b, total int64, i, count int) {
	transfers702.Lock()
	defer transfers702.Unlock()
	j.status.Current, j.status.Bytes, j.status.Total, j.status.Index, j.status.Count = key, b, total, i, count
}

func transfer702Lookup(owner transfer702Owner, id uuid.UUID, cancel bool) (transfer702Status, error) {
	transfers702.Lock()
	defer transfers702.Unlock()
	job := transfers702.jobs[id]
	if job == nil || job.owner != owner {
		return transfer702Status{}, apperr.ErrNotFound
	}
	if cancel && job.status.State == "running" {
		job.cancel()
	}
	return job.status, nil
}

func transfer702Start(owner transfer702Owner, src, dst connectors.DriveEditor, r connectors.TransferRequest) (transfer702Status, error) {
	transfers702.Lock()
	defer transfers702.Unlock()
	active, mine := 0, 0
	for _, j := range transfers702.jobs {
		if j.status.State == "running" {
			active++
			if j.owner.user == owner.user {
				mine++
			}
		}
	}
	if active >= 16 || mine >= 4 || len(transfers702.jobs) >= 2048 {
		return transfer702Status{}, apperr.ErrTooManyRequests
	}
	initial := transfer702Status{Job: uuid.New(), State: "running", Current: r.Key}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
	j := &transfer702Job{owner: owner, cancel: cancel, status: initial}
	transfers702.jobs[initial.Job] = j
	r.Progress = j.progress
	go func() {
		defer cancel()
		err := func() (err error) {
			defer func() {
				if recover() != nil {
					err = apperr.ErrInternal
				}
			}()
			return connectors.Transfer(ctx, src, dst, r)
		}()
		if err != nil && ctx.Err() != nil {
			err = ctx.Err()
		}
		transfers702.Lock()
		j.status.State, j.status.Message = transfer702Result(err)
		transfers702.Unlock()
		time.AfterFunc(10*time.Minute, func() {
			transfers702.Lock()
			defer transfers702.Unlock()
			delete(transfers702.jobs, initial.Job)
		})
	}()
	return initial, nil
}

type transfer702Identity struct {
	workspace uuid.UUID
	email     string
	config    connectors.TransferIdentity
}

func (h *s3GatewayHandler) transfer702Account(ctx context.Context, ws, id uuid.UUID) (connectors.DriveEditor, transfer702Identity, error) {
	var identity transfer702Identity
	accounts, err := h.app.Repositories.StorageAccount.DriveAccounts(ctx, ws, &id)
	if err != nil {
		return nil, identity, err
	}
	if len(accounts) != 1 {
		return nil, identity, apperr.ErrNotFound
	}
	a := accounts[0]
	identity.workspace = ws
	if a.AccountEmail != nil {
		identity.email = *a.AccountEmail
	}
	editor, config, err := ConnectorRegistry(h.app).TransferEditor(ctx, connectors.AccountInput{ID: a.ID, Settings: a.Settings}, a.Provider.Protocol, a.Provider.Slug)
	if err != nil {
		return nil, identity, apperr.New(apperr.KindBadGateway, "Storage account unavailable")
	}
	identity.config = config
	return editor, identity, nil
}

func (h *s3GatewayHandler) Transfer702(action string) fiber.Handler {
	return func(c fiber.Ctx) error {
		c.Set("Cache-Control", "no-store")
		user, err := currentUser(c)
		if err != nil {
			return err
		}
		ws, err := pathID(c, "wsId", "Invalid workspace id")
		if err != nil {
			return err
		}
		account, err := pathID(c, "accountId", "Invalid account id")
		if err != nil {
			return err
		}
		owner := transfer702Owner{user, ws, account}
		ctx := c.Context()
		roles := []string{"owner", "admin"}
		authorize := func(ctx context.Context) error {
			workspace, e := h.app.Repositories.Workspace.Get(ctx, ws)
			if e != nil {
				return e
			}
			_, e = requireOrgMember(ctx, h.app, workspace.OrganizationID, user, roles...)
			return e
		}
		if err = authorize(ctx); err != nil {
			return err
		}
		if action != "start" {
			id, e := uuid.Parse(c.Query("job"))
			if e != nil {
				return apperr.ErrNotFound
			}
			result, e := transfer702Lookup(owner, id, action == "cancel")
			if e != nil {
				return e
			}
			return dtos.OK(c, result)
		}
		var in transfer702Input
		if len(c.Body()) > 8192 || json.Unmarshal(c.Body(), &in) != nil || !in.valid(account) {
			return driveError(connectors.ErrInvalidPath)
		}
		src, sourceIdentity, err := h.transfer702Account(ctx, ws, account)
		if err != nil {
			return err
		}
		dst, targetIdentity, err := h.transfer702Account(ctx, ws, in.Target)
		if err != nil {
			return err
		}
		// Only Google moves use trash. Permanent cleanup requires an owner.
		if in.Move && !connectors.TransferUsesTrash(src) {
			roles = []string{"owner"}
			if err = authorize(ctx); err != nil {
				return err
			}
		}
		r := connectors.TransferRequest{Key: in.Key, ID: in.ID, Destination: in.Destination, Folder: in.Folder, Move: in.Move, Authorize: func(ctx context.Context) error {
			if e := authorize(ctx); e != nil {
				return e
			}
			_, a, e := h.transfer702Account(ctx, ws, account)
			if e != nil || a != sourceIdentity {
				return apperr.ErrForbidden
			}
			_, b, e := h.transfer702Account(ctx, ws, in.Target)
			if e != nil || b != targetIdentity {
				return apperr.ErrForbidden
			}
			return nil
		}}
		status, err := transfer702Start(owner, src, dst, r)
		if err != nil {
			return err
		}
		return dtos.OK(c, status)
	}
}
