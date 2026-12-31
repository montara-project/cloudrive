package handlers

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"mime"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"
	authservices "github.com/Authula/authula/core/services"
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
		// Both guards are optional.
		Password     string `json:"password"`
		MaxDownloads *int   `json:"max_downloads"`
	}
	input.Days = 7
	if err = c.Bind().JSON(&input); err != nil || input.FileID == "" || !validDrivePath(input.Key) || (input.Days != 1 && input.Days != 7 && input.Days != 30) {
		return apperr.New(apperr.KindBadRequest, "Choose a file with a provider ID and a lifetime of 1, 7 or 30 days")
	}
	if n := utf8.RuneCountInString(input.Password); n > 0 && (n < 8 || n > 128) {
		return apperr.New(apperr.KindBadRequest, "Use a password of 8 to 128 characters")
	}
	if n := input.MaxDownloads; n != nil && (*n < 1 || *n > maxLinkDownloads) {
		return apperr.New(apperr.KindBadRequest, "Use a download limit from 1 to %d", maxLinkDownloads)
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
	link := models.PublicLink{ID: uuid.New(), WorkspaceID: ws, AccountID: input.Account, FileID: id, FileName: obj.Key, CreatedAt: now, ExpiresAt: now.Add(time.Duration(input.Days) * 24 * time.Hour),
		HasPassword: input.Password != "", MaxDownloads: input.MaxDownloads}
	if link.HasPassword {
		if link.PasswordHash, err = linkPasswords.Hash(input.Password); err != nil {
			return err
		}
	}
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

type (
	linkSecret   struct{}
	linkPassword struct{}
)

const maxLinkDownloads = 100000

// The same argon2id hashing as sign-in passwords.
var linkPasswords = authservices.NewArgon2PasswordService()

// Use fixed URLs so proxy logs never need access to the capability.
// The header is "Share <token>", then the password in base64url if there is one.
func MaskPublicLink(c fiber.Ctx) error {
	value, ok := strings.CutPrefix(c.Get("Authorization"), "Share ")
	token, password, _ := strings.Cut(value, " ")
	if ok && len(token) == 64 {
		if _, err := hex.DecodeString(token); err == nil {
			c.Locals(linkSecret{}, strings.Clone(token))
			if raw, err := base64.RawURLEncoding.DecodeString(password); err == nil {
				c.Locals(linkPassword{}, string(raw))
			}
		}
	}
	c.Request().Header.Del("Authorization")
	c.Set("Cache-Control", "private, no-store")
	c.Set("Referrer-Policy", "no-referrer")
	return c.Next()
}

var errLinkUsed = apperr.New(apperr.KindGone, "This link has reached its download limit")

// checkLinkGuards asks for the password first: only people who know it learn
// that the downloads are used up.
func checkLinkGuards(c fiber.Ctx, l models.PublicLink) error {
	if l.PasswordHash != "" {
		password, _ := c.Locals(linkPassword{}).(string)
		if password == "" {
			return apperr.New(apperr.KindUnauthorized, "This link needs a password")
		}
		if len(password) > 4*128 || !linkPasswords.Verify(password, l.PasswordHash) {
			return apperr.New(apperr.KindForbidden, "Wrong password")
		}
	}
	if l.MaxDownloads != nil && l.DownloadCount >= *l.MaxDownloads {
		return errLinkUsed
	}
	return nil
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
		if err = checkLinkGuards(c, l); err != nil {
			return err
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
		_, fresh, err := h.repo.Find(ctx, token)
		if err != nil || !bytes.Equal(account.Settings, fresh.Settings) {
			if body != nil {
				body.Close()
			}
			return fiber.ErrNotFound
		}
		c.Set("X-Content-Type-Options", "nosniff")
		if !download {
			return dtos.OK(c, fiber.Map{"name": obj.Key, "size": obj.Size})
		}
		// Count last, so a failed lookup does not use up a download.
		if counted, err := h.repo.CountDownload(ctx, l.ID); err != nil || !counted {
			body.Close()
			if err != nil {
				return err
			}
			return errLinkUsed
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
