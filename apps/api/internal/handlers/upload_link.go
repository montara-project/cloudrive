package handlers

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"mime"
	"path"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const maxUploadLinkFiles = 1000

// UploadLinkHandler lets people without an account add files to one pool
// folder. See docs/upload-links.md for what a visitor can and cannot learn.
type UploadLinkHandler struct {
	links   uploadLinks
	gate    poolUploadGate
	uploads *poolUploads
}

func NewUploadLinks(a *app.Application) *UploadLinkHandler {
	return newUploadLinks(NewPoolUploads(a))
}

func newUploadLinks(u *poolUploads) *UploadLinkHandler {
	links := uploadLinks{u.db}
	return &UploadLinkHandler{links: links, gate: u.gate, uploads: &poolUploads{db: u.db, box: u.box, gate: uploadLinkGate{u.gate}, links: &links}}
}

// uploadLinkGate takes the scope from the link instead of a signed-in user.
type uploadLinkGate struct{ poolUploadGate }

type uploadLinkKey struct{}

func (uploadLinkGate) Scope(c fiber.Ctx) (ws, user, pool uuid.UUID, err error) {
	l, ok := c.Locals(uploadLinkKey{}).(uploadLink)
	if !ok {
		return ws, user, pool, apperr.ErrNotFound
	}
	return l.Workspace, l.creator, l.Pool, nil
}

// An extension, a MIME type or a MIME group, as in the HTML accept attribute.
var uploadLinkType = regexp.MustCompile(`^(\.[a-z0-9][a-z0-9._+-]{0,19}|[a-z0-9.+-]{1,60}/(\*|[a-z0-9.+-]{1,100}))$`)

// accepts checks the name and the declared type, not the content.
func (l uploadLink) accepts(name, kind string) bool {
	name = strings.ToLower(name)
	known, _, _ := mime.ParseMediaType(mime.TypeByExtension(path.Ext(name)))
	return len(l.AllowedTypes) == 0 || slices.ContainsFunc(l.AllowedTypes, func(t string) bool {
		if t[0] == '.' {
			return strings.HasSuffix(name, t)
		}
		match := func(kind string) bool {
			group, all := strings.CutSuffix(t, "*")
			return kind == t || all && strings.HasPrefix(kind, group)
		}
		// A known extension must not contradict the declared type.
		return match(kind) && (known == "" || match(known))
	})
}

func (h *UploadLinkHandler) Create(c fiber.Ctx) error {
	ws, user, pool, err := h.gate.Scope(c)
	if err != nil {
		return err
	}
	in := struct {
		Folder       string   `json:"folder_id"`
		Name         string   `json:"name"`
		Days         int      `json:"days"`
		MaxFiles     int      `json:"max_files"`
		MaxFileSize  int64    `json:"max_file_size"`
		AllowedTypes []string `json:"allowed_types"`
	}{Days: 7}
	if err = c.Bind().JSON(&in); err != nil || in.Folder == "" || !slices.Contains([]int{1, 7, 30}, in.Days) {
		return apperr.New(apperr.KindBadRequest, "Choose a folder and a lifetime of 1, 7 or 30 days")
	}
	in.Name = strings.TrimSpace(in.Name)
	if n := utf8.RuneCountInString(in.Name); n < 1 || n > 255 || strings.ContainsRune(in.Name, 0) {
		return apperr.New(apperr.KindBadRequest, "Enter a title of up to 255 characters")
	}
	if in.MaxFiles < 1 || in.MaxFiles > maxUploadLinkFiles || in.MaxFileSize < 1 || in.MaxFileSize > maxPoolUploadSize {
		return apperr.New(apperr.KindBadRequest, "Use 1 to %d files and a size limit of up to 5 TB", maxUploadLinkFiles)
	}
	types := []string{}
	for _, t := range in.AllowedTypes {
		t = strings.ToLower(strings.TrimSpace(t))
		if !uploadLinkType.MatchString(t) || len(types) == 50 {
			return apperr.New(apperr.KindBadRequest, "Use file types such as .pdf or image/*")
		}
		types = append(types, t)
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolTimeout)
	defer cancel()
	// Proves that the folder is inside this pool and can receive files.
	targets, err := h.gate.Candidates(ctx, ws, user, pool, in.Folder)
	if err != nil {
		return err
	}
	if len(targets.Accounts) == 0 {
		return apperr.New(apperr.KindConflict, "No account in this pool can add files to this folder right now")
	}
	secret := make([]byte, 32)
	rand.Read(secret)
	token := hex.EncodeToString(secret)
	link, err := h.links.create(ctx, uploadLink{Workspace: ws, Pool: pool, Folder: targets.Folder, Name: in.Name, MaxFiles: in.MaxFiles,
		MaxFileSize: in.MaxFileSize, AllowedTypes: types, creator: user}, token, in.Days)
	if err != nil {
		return err
	}
	return dtos.Created(c, fiber.Map{"token": token, "link": link}, "Upload link created")
}

func (h *UploadLinkHandler) List(c fiber.Ctx) error {
	ws, _, pool, err := h.gate.Scope(c)
	if err != nil {
		return err
	}
	links, err := h.links.list(c.Context(), ws, pool)
	if err != nil {
		return err
	}
	return dtos.OK(c, links)
}

func (h *UploadLinkHandler) Revoke(c fiber.Ctx) error {
	ws, _, pool, err := h.gate.Scope(c)
	if err != nil {
		return err
	}
	id, err := pathID(c, "linkId", "Invalid link id")
	if err != nil {
		return err
	}
	if err = h.links.revoke(c.Context(), ws, pool, id); err != nil {
		return err
	}
	return c.SendStatus(204)
}

// Open resolves the token that MaskPublicLink took from the header. Every
// public route runs it, so a revoked link also stops a running upload.
func (h *UploadLinkHandler) Open(c fiber.Ctx) error {
	token, ok := c.Locals(linkSecret{}).(string)
	link, err := uploadLink{}, error(apperr.ErrNotFound)
	if ok {
		link, err = h.links.find(c.Context(), token)
	}
	if err == nil && c.Params("uploadId") != "" {
		var id uuid.UUID
		if id, err = pathID(c, "uploadId", "Invalid upload id"); err == nil {
			if ok, err = h.links.owns(c.Context(), link, id); err == nil && !ok {
				err = apperr.ErrNotFound
			}
		}
	}
	if err != nil {
		c.RequestCtx().SetConnectionClose() // a chunk may stay unread
		return err
	}
	c.Locals(uploadLinkKey{}, link)
	return c.Next()
}

// Info describes the limits. It never names the folder, pool or its files.
func (h *UploadLinkHandler) Info(c fiber.Ctx) error {
	l := c.Locals(uploadLinkKey{}).(uploadLink)
	return dtos.OK(c, fiber.Map{"name": l.Name, "expires_at": l.ExpiresAt, "max_file_size": l.MaxFileSize,
		"allowed_types": l.AllowedTypes, "remaining_files": max(0, l.MaxFiles-l.FileCount)})
}

func (h *UploadLinkHandler) Start(c fiber.Ctx) error {
	l := c.Locals(uploadLinkKey{}).(uploadLink)
	var in poolUploadInput
	if len(c.Body()) > 8192 || json.Unmarshal(c.Body(), &in) != nil || !in.valid() {
		return poolUploadFail(c, 400, "invalid_request", "Invalid file name or size", nil)
	}
	if *in.Size > l.MaxFileSize {
		return poolUploadFail(c, 413, "file_too_large", "This file is larger than the link allows", nil)
	}
	if !l.accepts(in.Name, in.Mime) {
		return poolUploadFail(c, 415, "type_not_allowed", "This link does not accept this type of file", nil)
	}
	// Derived, so a visitor cannot address uploads made outside this link.
	in.Key, in.Folder = uuid.NewSHA1(l.ID, in.Key[:]), l.Folder
	original, err := in.Name, error(nil)
	if in.Name, err = h.links.reserve(c.Context(), l, in.Key, in.Name); err != nil {
		return err
	}
	err = h.uploads.start(c, l.Workspace, l.creator, l.Pool, in)
	if err == nil && uploadCode(c) == "name_exists" {
		// Saying so would reveal what the folder contains.
		ext := path.Ext(original)
		in.Name = strings.TrimSpace(strings.TrimSuffix(original, ext) + " (" + in.Key.String()[:8] + ")" + ext)
		if err = h.links.rename(c.Context(), in.Key, in.Name); err != nil {
			return err
		}
		err = h.uploads.start(c, l.Workspace, l.creator, l.Pool, in)
	}
	return h.redact(c, err)
}

func (h *UploadLinkHandler) Status(c fiber.Ctx) error { return h.redact(c, h.uploads.Get(c)) }
func (h *UploadLinkHandler) Chunk(c fiber.Ctx) error  { return h.redact(c, h.uploads.Chunk(c)) }
func (h *UploadLinkHandler) Cancel(c fiber.Ctx) error { return h.redact(c, h.uploads.Cancel(c)) }

func uploadCode(c fiber.Ctx) string {
	var body struct{ Code string }
	_ = json.Unmarshal(c.Response().Body(), &body)
	return body.Code
}

// redact keeps only what a visitor needs to continue an upload. The pool
// response also names accounts, folders and Google files.
func (h *UploadLinkHandler) redact(c fiber.Ctx, err error) error {
	var known *apperr.Error
	if errors.As(err, &known) {
		return apperr.New(known.Kind, "This link cannot receive files right now")
	}
	if err != nil {
		return err
	}
	var body struct {
		Code string `json:"code,omitempty"`
		Data *struct {
			ID        uuid.UUID `json:"id"`
			Size      int64     `json:"size"`
			State     string    `json:"state"`
			Reason    string    `json:"reason"`
			Offset    int64     `json:"offset"`
			ChunkSize int64     `json:"chunk_size"`
			ChunkMax  int64     `json:"max_chunk_size"`
			Failovers int       `json:"failovers"`
		} `json:"data,omitempty"`
	}
	if err = json.Unmarshal(c.Response().Body(), &body); err != nil {
		return err
	}
	if body.Code == "name_exists" {
		body.Code = "busy"
	}
	return c.JSON(body)
}
