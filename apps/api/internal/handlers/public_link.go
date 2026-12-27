package handlers

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"mime"
	"strings"
	"time"
	"unicode"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type PublicLinkHandler struct {
	app        *app.Application
	repo       repositories.PublicLinks
	references func(context.Context, models.StorageAccount) (connectors.FileReferences, error)
}

func NewPublicLinks(a *app.Application) *PublicLinkHandler {
	h := &PublicLinkHandler{app: a, repo: repositories.PublicLinks{DB: a.DB}}
	h.references = func(ctx context.Context, account models.StorageAccount) (connectors.FileReferences, error) {
		conn, err := ConnectorRegistry(a).For(ctx, connectors.AccountInput{ID: account.ID, Settings: account.Settings}, "oauth2_cloud", "google_drive")
		if err != nil {
			return nil, err
		}
		provider, ok := conn.(connectors.FileReferenceProvider)
		if !ok {
			return nil, connectors.ErrNotSupported
		}
		return provider.FileReferences(account.Settings)
	}
	return h
}

func (h *PublicLinkHandler) admin(c fiber.Ctx) (uuid.UUID, error) {
	uid, err := currentUser(c)
	if err != nil {
		return uuid.Nil, err
	}
	ws, err := pathID(c, "wsId", "Invalid workspace id")
	if err != nil {
		return uuid.Nil, err
	}
	w, err := h.app.Repositories.Workspace.Get(c.Context(), ws)
	if err != nil {
		return uuid.Nil, err
	}
	_, err = requireOrgMember(c.Context(), h.app, w.OrganizationID, uid, "owner", "admin")
	return ws, err
}

func (h *PublicLinkHandler) Create(c fiber.Ctx) error {
	ws, err := h.admin(c)
	if err != nil {
		return err
	}
	var input struct {
		Account uuid.UUID `json:"account_id"`
		FileID  string    `json:"file_id"`
		Key     string    `json:"key"`
		Days    int       `json:"days"`
	}
	input.Days = 7
	if err = c.Bind().JSON(&input); err != nil || input.FileID == "" || !validDrivePath(input.Key) || (input.Days != 1 && input.Days != 7 && input.Days != 30) {
		return apperr.New(apperr.KindBadRequest, "Choose a file with a provider ID and a lifetime of 1, 7 or 30 days")
	}
	ctx, cancel := context.WithTimeout(c.Context(), 30*time.Second)
	defer cancel()
	account, err := h.repo.Account(ctx, ws, input.Account)
	if err != nil {
		return apperr.ErrNotFound
	}
	refs, err := h.references(ctx, account)
	if err != nil {
		return driveError(err)
	}
	id, err := refs.ResolveFile(ctx, input.Key)
	if err != nil {
		return driveError(err)
	}
	if input.FileID != id {
		return driveError(connectors.ErrCollision)
	}
	_, obj, err := refs.ReadFile(ctx, id, false)
	if err != nil {
		return driveError(err)
	}
	secret := make([]byte, 32)
	rand.Read(secret)
	token := hex.EncodeToString(secret)
	now := time.Now().UTC()
	link := models.PublicLink{ID: uuid.New(), WorkspaceID: ws, AccountID: input.Account, FileID: id, FileName: obj.Key, CreatedAt: now, ExpiresAt: now.Add(time.Duration(input.Days) * 24 * time.Hour)}
	if err = h.repo.Create(ctx, link, token); err != nil {
		return err
	}
	c.Set("Cache-Control", "private, no-store")
	return dtos.Created(c, fiber.Map{"token": token, "link": link}, "Public link created")
}

func (h *PublicLinkHandler) List(c fiber.Ctx) error {
	ws, err := h.admin(c)
	if err != nil {
		return err
	}
	links, err := h.repo.List(c.Context(), ws)
	if err != nil {
		return err
	}
	c.Set("Cache-Control", "private, no-store")
	return dtos.OK(c, links)
}

func (h *PublicLinkHandler) Revoke(c fiber.Ctx) error {
	ws, err := h.admin(c)
	if err != nil {
		return err
	}
	id, err := pathID(c, "linkId", "Invalid link id")
	if err != nil {
		return err
	}
	if err = h.repo.Revoke(c.Context(), ws, id); err != nil {
		return err
	}
	return c.SendStatus(204)
}

type linkSecret struct{}

// Strip the secret before access logging, panic reporting or error handling.
// Only the two fixed routes below may consume it.
func MaskPublicLink(c fiber.Ctx) error {
	token, action, _ := strings.Cut(strings.TrimPrefix(c.Path(), "/v1/public-links/"), "/")
	path := "/v1/public-links/metadata"
	if action == "" || action == "download" {
		if len(token) == 64 {
			if _, err := hex.DecodeString(token); err == nil {
				c.Locals(linkSecret{}, strings.Clone(token))
				if action == "download" {
					path = "/v1/public-links/download"
				}
			}
		}
	}
	c.Path(path)
	c.Request().SetRequestURI(path)
	c.Set("Cache-Control", "private, no-store")
	c.Set("Referrer-Policy", "no-referrer")
	return c.Next()
}

func (h *PublicLinkHandler) Public(download bool) fiber.Handler {
	return func(c fiber.Ctx) error {
		token, ok := c.Locals(linkSecret{}).(string)
		if !ok || c.Method() != fiber.MethodGet {
			return fiber.ErrNotFound
		}
		ctx, cancel := context.WithCancel(c.Context())
		stream := &driveStream{idle: time.Minute, cancel: cancel, deadline: c.RequestCtx().Conn().SetWriteDeadline}
		stream.timer = time.AfterFunc(stream.idle, cancel)
		defer func() {
			if stream.body == nil {
				stream.Close()
			}
		}()
		l, account, err := h.repo.Find(ctx, token)
		if err != nil {
			return fiber.ErrNotFound
		}
		refs, err := h.references(ctx, account)
		if err != nil {
			return fiber.ErrNotFound
		}
		body, obj, err := refs.ReadFile(ctx, l.FileID, download)
		if err != nil {
			return fiber.ErrNotFound
		}
		// Do not start serving a link revoked or expired during a slow Drive lookup.
		current, fresh, err := h.repo.Find(ctx, token)
		if err != nil || current != l || !bytes.Equal(account.Settings, fresh.Settings) {
			if body != nil {
				body.Close()
			}
			return fiber.ErrNotFound
		}
		c.Set("X-Content-Type-Options", "nosniff")
		if !download {
			return dtos.OK(c, fiber.Map{"name": obj.Key, "size": obj.Size})
		}
		name := strings.Map(func(r rune) rune {
			if unicode.IsControl(r) || r == '/' || r == '\\' {
				return '_'
			}
			return r
		}, obj.Key)
		c.Set("Content-Type", "application/octet-stream")
		c.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
		stream.Reader, stream.body = body, body
		return c.SendStream(stream, int(obj.Size))
	}
}
