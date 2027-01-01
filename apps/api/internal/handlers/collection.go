package handlers

import (
	"strings"
	"unicode"
	"unicode/utf8"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// collectionHandler groups files of any account in a workspace. Members can
// read collections; owners and admins change them.
type collectionHandler struct{ app *app.Application }

func (h *collectionHandler) Register(v1 fiber.Router, auth fiber.Handler) {
	const path = "/workspaces/:wsId/collections"
	v1.Get(path, auth, h.List)
	v1.Post(path, auth, h.Create)
	v1.Patch(path+"/:collectionId", auth, h.Rename)
	v1.Delete(path+"/:collectionId", auth, h.Delete)
	v1.Get(path+"/:collectionId/items", auth, h.Items)
	v1.Post(path+"/:collectionId/items", auth, h.AddItem)
	v1.Delete(path+"/:collectionId/items/:itemId", auth, h.RemoveItem)
}

func (h *collectionHandler) repo() *repositories.CollectionRepository {
	return &h.app.Repositories.Collection
}

func (h *collectionHandler) workspace(c fiber.Ctx, roles ...string) (ws, user uuid.UUID, err error) {
	if user, err = currentUser(c); err != nil {
		return
	}
	if ws, err = pathID(c, "wsId", "Invalid workspace id"); err != nil {
		return
	}
	w, err := h.app.Repositories.Workspace.Get(c.Context(), ws)
	if err != nil {
		return
	}
	_, err = requireOrgMember(c.Context(), h.app, w.OrganizationID, user, roles...)
	return
}

func (h *collectionHandler) collection(c fiber.Ctx, roles ...string) (ws, id uuid.UUID, err error) {
	if ws, _, err = h.workspace(c, roles...); err == nil {
		id, err = pathID(c, "collectionId", "Invalid collection id")
	}
	return
}

func collectionText(s string, limit int) bool {
	return utf8.ValidString(s) && utf8.RuneCountInString(s) <= limit && !strings.ContainsFunc(s, unicode.IsControl)
}

func collectionName(c fiber.Ctx) (string, error) {
	var input struct {
		Name string `json:"name"`
	}
	err := c.Bind().JSON(&input)
	name := strings.TrimSpace(input.Name)
	if err != nil || name == "" || !collectionText(name, 100) {
		return "", apperr.New(apperr.KindBadRequest, "Use a collection name of 1 to 100 characters")
	}
	return name, nil
}

func (h *collectionHandler) List(c fiber.Ctx) error {
	ws, _, err := h.workspace(c)
	if err != nil {
		return err
	}
	list, err := h.repo().List(c.Context(), ws)
	if err != nil {
		return err
	}
	return dtos.OK(c, list)
}

func (h *collectionHandler) Create(c fiber.Ctx) error {
	ws, user, err := h.workspace(c, "owner", "admin")
	if err != nil {
		return err
	}
	name, err := collectionName(c)
	if err != nil {
		return err
	}
	created, err := h.repo().Create(c.Context(), ws, user, name)
	if err != nil {
		return err
	}
	return dtos.Created(c, created, "Collection created")
}

func (h *collectionHandler) Rename(c fiber.Ctx) error {
	ws, id, err := h.collection(c, "owner", "admin")
	if err != nil {
		return err
	}
	name, err := collectionName(c)
	if err != nil {
		return err
	}
	if err := h.repo().Rename(c.Context(), ws, id, name); err != nil {
		return err
	}
	return c.SendStatus(fiber.StatusNoContent)
}

func (h *collectionHandler) Delete(c fiber.Ctx) error {
	ws, id, err := h.collection(c, "owner", "admin")
	if err != nil {
		return err
	}
	if err := h.repo().Delete(c.Context(), ws, id); err != nil {
		return err
	}
	return c.SendStatus(fiber.StatusNoContent)
}

func (h *collectionHandler) Items(c fiber.Ctx) error {
	ws, id, err := h.collection(c)
	if err != nil {
		return err
	}
	var q dtos.ListQuery
	if err := lib.ValidateRequestQuery(c, &q); err != nil {
		return err
	}
	q.Clamp()
	current, err := h.repo().Get(c.Context(), ws, id)
	if err != nil {
		return err
	}
	items, err := h.repo().Items(c.Context(), ws, id, listParams(q))
	if err != nil {
		return err
	}
	meta := dtos.ListMeta(current.ItemCount, q.Offset, q.Limit)
	meta["name"] = current.Name
	return dtos.List(c, items, meta)
}

func (h *collectionHandler) AddItem(c fiber.Ctx) error {
	ws, id, err := h.collection(c, "owner", "admin")
	if err != nil {
		return err
	}
	var input struct {
		AccountID uuid.UUID `json:"account_id"`
		FileID    string    `json:"file_id"`
		Key       string    `json:"key"`
		Name      string    `json:"name"`
		MimeType  string    `json:"mime_type"`
		SizeBytes *int64    `json:"size_bytes"`
		IsFolder  bool      `json:"is_folder"`
	}
	if err := c.Bind().JSON(&input); err != nil || input.AccountID == uuid.Nil || input.FileID == "" && input.Key == "" ||
		!collectionText(input.FileID, 1024) || input.Key != "" && (!validDrivePath(input.Key) || !collectionText(input.Key, 4096)) ||
		strings.TrimSpace(input.Name) == "" || !collectionText(input.Name, 1024) || !collectionText(input.MimeType, 255) ||
		input.SizeBytes != nil && *input.SizeBytes < 0 {
		return apperr.New(apperr.KindBadRequest, "Choose a file or folder from a connected account")
	}
	if connectors.IsVirtualBlob(input.Key) {
		return driveError(connectors.ErrVirtualBlob)
	}
	item, err := h.repo().AddItem(c.Context(), ws, id, models.CollectionItem{
		AccountID: input.AccountID, FileID: input.FileID, Key: input.Key, Name: input.Name,
		MimeType: input.MimeType, SizeBytes: input.SizeBytes, IsFolder: input.IsFolder,
	})
	if err != nil {
		return err
	}
	return dtos.Created(c, fiber.Map{"id": item}, "Added to collection")
}

func (h *collectionHandler) RemoveItem(c fiber.Ctx) error {
	ws, id, err := h.collection(c, "owner", "admin")
	if err != nil {
		return err
	}
	item, err := pathID(c, "itemId", "Invalid item id")
	if err != nil {
		return err
	}
	if err := h.repo().RemoveItem(c.Context(), ws, id, item); err != nil {
		return err
	}
	return c.SendStatus(fiber.StatusNoContent)
}
