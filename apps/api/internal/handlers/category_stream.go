package handlers

import (
	"bufio"
	"bytes"
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

var categoryStreams = struct {
	sync.Mutex
	active int
	users  map[uuid.UUID]int
}{users: make(map[uuid.UUID]int)}

func reserveCategoryStream(user uuid.UUID) func() {
	s := &categoryStreams
	s.Lock()
	defer s.Unlock()
	if s.active >= 64 || s.users[user] >= 4 {
		return nil
	}
	s.active++
	s.users[user]++
	return func() {
		s.Lock()
		defer s.Unlock()
		s.active--
		s.users[user]--
		if s.users[user] == 0 {
			delete(s.users, user)
		}
	}
}

// Authorization has already validated the JWT. Its expiry may only shorten
// the connection lifetime, never grant access or extend the server limit.
func categoryDeadline(auth string) time.Time {
	limit := time.Now().Add(90 * time.Second)
	parts := strings.Split(auth, ".")
	if len(parts) == 3 {
		var claims struct {
			Exp int64 `json:"exp"`
		}
		raw, err := base64.RawURLEncoding.DecodeString(parts[1])
		if err == nil && json.Unmarshal(raw, &claims) == nil && claims.Exp > 0 {
			if exp := time.Unix(claims.Exp, 0); exp.Before(limit) {
				return exp
			}
		}
	}
	return limit
}

func (h *s3GatewayHandler) DriveCategoryStatus(c fiber.Ctx) error {
	ws, err := h.driveWorkspace(c)
	if err != nil {
		return err
	}
	source, drive := strings.Clone(c.Query("source")), strings.Clone(c.Query("drive_id"))
	if c.Query("account") != "" || !validCategorySource(source, drive) {
		return apperr.New(apperr.KindBadRequest, "Invalid filter")
	}
	pool, err := parseCategoryPool(c.Query("pool_id"))
	if err != nil {
		return err
	}
	user, _ := currentUser(c)
	owner := categoryOwner{user, ws}
	// Fiber recycles request buffers as soon as the handler returns.
	accounts, providers := strings.Clone(c.Query("accounts")), strings.Clone(c.Query("providers"))
	monitor := c.Query("monitor") == "1"
	read := func(parent context.Context) (dtos.Metadata, error) {
		ctx, cancel := context.WithTimeout(parent, 5*time.Second)
		defer cancel()
		snapshot, err := readCategorySnapshot(ctx, h.app.DB, owner, accounts, providers, categorySelection{source, drive, pool}, monitor)
		if err == nil && monitor {
			snapshot.metadata["accounts"] = snapshot.monitor
			snapshot.metadata["can_manage"] = snapshot.canManage
		}
		return snapshot.metadata, err
	}
	c.Set("Cache-Control", "private, no-store, no-transform")
	c.Vary("Accept")
	if !strings.Contains(c.Get("Accept"), "text/event-stream") {
		status, err := read(c.Context())
		if errors.Is(err, sql.ErrNoRows) {
			return apperr.New(apperr.KindForbidden, "Access denied")
		}
		if err != nil {
			return err
		}
		return c.JSON(status)
	}
	release := reserveCategoryStream(user)
	if release == nil {
		return c.SendStatus(fiber.StatusTooManyRequests)
	}
	deadline := categoryDeadline(c.Get("Authorization"))
	shutdown := c.RequestCtx().Done()
	c.Set("Content-Type", "text/event-stream")
	c.Set("X-Accel-Buffering", "no")
	return c.SendStreamWriter(func(w *bufio.Writer) {
		// Renew through Authorization before the server's three-minute write limit.
		defer release()
		ctx, cancel := context.WithDeadline(context.Background(), deadline)
		go func() {
			select {
			case <-shutdown:
				cancel()
			case <-ctx.Done():
			}
		}()
		defer cancel()
		streamCategoryStatus(ctx, w, 2*time.Second, monitor, read)
	})
}

func streamCategoryStatus(ctx context.Context, w *bufio.Writer, interval time.Duration, monitor bool, read func(context.Context) (dtos.Metadata, error)) {
	var last []byte
	for {
		status, err := read(ctx)
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			if errors.Is(err, sql.ErrNoRows) || errors.Is(err, apperr.ErrForbidden) || errors.Is(err, apperr.ErrNotFound) {
				_, _ = w.WriteString("event: revoked\ndata: {}\n\n")
				_ = w.Flush()
			}
			return
		}
		data, err := json.Marshal(status)
		if err != nil {
			return
		}
		if bytes.Equal(last, data) {
			// Flush comments even while queued to detect disconnected clients.
			_, err = w.WriteString(": keepalive\n\n")
		} else {
			_, err = w.WriteString("data: " + string(data) + "\n\n")
			last = data
		}
		if err != nil || w.Flush() != nil || (status["indexing"] != true && !monitor) {
			return
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(interval):
		}
	}
}
