package handlers

import (
	"context"
	"errors"
	"sync"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"golang.org/x/oauth2"
)

type owner704 struct{ ws, account, user uuid.UUID }
type progress704 struct {
	Job     string `json:"job"`
	State   string `json:"state"`
	Bytes   int64  `json:"bytes"`
	Total   int64  `json:"total"`
	Message string `json:"message"`
}
type job704 struct {
	owner    owner704
	file     string
	cancel   context.CancelFunc
	progress progress704
}

var jobs704 = struct {
	sync.Mutex
	all map[string]*job704
}{all: map[string]*job704{}}

func inspect704(c fiber.Ctx, owner owner704, cancel bool) error {
	jobs704.Lock()
	defer jobs704.Unlock()
	j := jobs704.all[c.Query("job")]
	if j == nil || j.owner != owner {
		return apperr.ErrNotFound
	}
	if cancel && j.cancel != nil {
		j.cancel()
	}
	return dtos.OK(c, j.progress)
}
func (h *s3GatewayHandler) start704(request context.Context, c fiber.Ctx, owner owner704, q connectors.Tools704Request) error {
	if q.ID == "" || q.Parent == "" || q.Revision == "" || q.Head == "" || q.Confirm == "" || q.Copy == q.Risk {
		return apperr.New(apperr.KindConflict, "Confirm destination and revision.")
	}
	// Take the editor and its identity from the same registry snapshot.
	editor, identity, err := h.transfer702Account(request, owner.ws, owner.account)
	if err != nil {
		return err
	}
	provider, ok := editor.(connectors.Tools704Provider)
	settings, google := identity.config.GoogleDriveSettings()
	if !ok || !google {
		return apperr.ErrNotFound
	}
	jobs704.Lock()
	defer jobs704.Unlock()
	active := 0
	for _, j := range jobs704.all {
		if j.cancel != nil {
			active++
			if j.owner.account == owner.account && j.file == q.ID {
				return apperr.New(apperr.KindConflict, "A restore is already running.")
			}
		}
	}
	if active >= 3 || len(jobs704.all) >= 1024 {
		return apperr.New(apperr.KindTooManyRequests, "Restore queue is full.")
	}
	// Do not retain a recycled Fiber request or its deadline.
	base := context.Background()
	if client := c.Context().Value(oauth2.HTTPClient); client != nil {
		base = context.WithValue(base, oauth2.HTTPClient, client)
	}
	ctx, cancel := context.WithCancel(base)
	id := uuid.NewString()
	j := &job704{owner, q.ID, cancel, progress704{Job: id, State: "queued"}}
	jobs704.all[id] = j
	q.Progress = func(state string, n, total int64) {
		jobs704.Lock()
		defer jobs704.Unlock()
		j.progress.State = state
		j.progress.Bytes = n
		j.progress.Total = total
	}
	q.Authorize = func(ctx context.Context) error {
		check, stop := context.WithTimeout(ctx, 20*time.Second)
		defer stop()
		ws, e := h.app.Repositories.Workspace.Get(check, owner.ws)
		if e != nil {
			return connectors.ErrDenied
		}
		if _, e = requireOrgMember(check, h.app, ws.OrganizationID, owner.user, "owner", "admin"); e != nil {
			return connectors.ErrDenied
		}
		_, current, e := h.transfer702Account(check, owner.ws, owner.account)
		if e != nil || current != identity {
			return connectors.ErrDenied
		}
		return check.Err()
	}
	go func() {
		defer cancel()
		timer := time.AfterFunc(3*time.Minute, cancel)
		original := q.Progress
		q.Progress = func(state string, n, total int64) { timer.Reset(3 * time.Minute); original(state, n, total) }
		_, err := provider.Tools704(ctx, settings, "restore", q)
		timer.Stop()
		jobs704.Lock()
		defer jobs704.Unlock()
		j.cancel = nil
		j.progress.State = "done"
		if err != nil {
			j.progress.State = "failed"
			j.progress.Message = "Restore could not be verified. Check Google Drive before trying again."
			switch {
			case ctx.Err() != nil:
				j.progress.State = "canceled"
				j.progress.Message = "Stopped. Check Google Drive if the last chunk was already sent."
			case errors.Is(err, connectors.ErrGoogleQuota):
				j.progress.Message = "Google quota or upload access prevented restore."
			case errors.Is(err, connectors.ErrDenied), errors.Is(err, connectors.ErrToolsChanged):
				j.progress.Message = "File or permissions changed. Check Google Drive."
			}
			if q.Pin {
				j.progress.Message += " The revision may remain kept forever."
			}
		}
		time.AfterFunc(15*time.Minute, func() { jobs704.Lock(); delete(jobs704.all, id); jobs704.Unlock() })
	}()
	return dtos.OK(c, j.progress)
}
