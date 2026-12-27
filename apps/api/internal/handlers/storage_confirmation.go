package handlers

import (
	"bytes"
	"encoding/json"
	"html/template"
	"sync"
	"time"

	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/lib/provideroauth"
	"cloudrive/api/internal/models"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// The external identity is only known after OAuth exchange. Keep sealed
// credentials server-side for the brief, single-use confirmation window.
type pendingOAuth struct {
	workspace, user uuid.UUID
	provider        models.Provider
	profile         provideroauth.Profile
	sealed          string
	expires         time.Time
}
type pendingConnections struct {
	sync.Mutex
	entries map[string]pendingOAuth
}

var confirmationPage = template.Must(template.New("confirm").Parse(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Confirm storage connection</title><main><h1>Confirm storage connection</h1><p>“{{.Name}}” already uses this account in your organization. Continue connecting it here? An existing connection in this workspace will be refreshed.</p><form method="post" action="{{.Action}}"><input type="hidden" name="ticket" value="{{.Ticket}}"><button>Continue</button> <a href="{{.Cancel}}">Cancel</a></form></main></html>`))

func (h *storageAccountOAuthHandler) prompt(c fiber.Ctx, name string, entry pendingOAuth, creds connectors.Credentials) error {
	box := h.app.Repositories.StorageAccount.Box
	if box == nil {
		return apperr.ErrForbidden
	}
	sealed, err := box.Encrypt(marshalCredentials(creds))
	if err != nil {
		return err
	}
	entry.sealed = sealed
	entry.expires = time.Now().Add(2 * time.Minute)
	ticket := uuid.NewString()
	h.pending.Lock()
	if h.pending.entries == nil {
		h.pending.entries = map[string]pendingOAuth{}
	}
	h.pending.entries[ticket] = entry
	h.pending.Unlock()
	time.AfterFunc(2*time.Minute, func() { h.pending.Lock(); delete(h.pending.entries, ticket); h.pending.Unlock() })
	var buf bytes.Buffer
	err = confirmationPage.Execute(&buf, map[string]string{"Name": name, "Action": "/v1/storage/oauth/" + entry.provider.Slug + "/confirm", "Ticket": ticket, "Cancel": h.app.Config.App.WebURL + "/storage"})
	if err != nil {
		return err
	}
	c.Set("Cache-Control", "no-store")
	c.Set("Referrer-Policy", "no-referrer")
	c.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'")
	return c.Type("html").Send(buf.Bytes())
}

func (h *storageAccountOAuthHandler) Confirm(c fiber.Ctx) error {
	ticket := c.FormValue("ticket")
	h.pending.Lock()
	entry, ok := h.pending.entries[ticket]
	delete(h.pending.entries, ticket)
	h.pending.Unlock()
	if !ok || entry.provider.Slug != c.Params("provider_slug") || time.Now().After(entry.expires) {
		return apperr.New(apperr.KindBadRequest, "Confirmation expired. Reconnect from Storage.")
	}
	ctx := c.Context()
	ws, err := h.app.Repositories.Workspace.Get(ctx, entry.workspace)
	if err != nil {
		return err
	}
	if _, err = requireOrgMember(ctx, h.app, ws.OrganizationID, entry.user, "owner", "admin"); err != nil {
		return err
	}
	raw, err := h.app.Repositories.StorageAccount.Box.Decrypt(entry.sealed)
	if err != nil {
		return err
	}
	var creds connectors.Credentials
	if json.Unmarshal(raw, &creds) != nil {
		return apperr.ErrForbidden
	}
	if err = h.upsertConnectedAccount(ctx, ws, entry.provider, entry.user, creds, entry.profile); err != nil {
		return err
	}
	h.app.AccountsChanged()
	c.Set(fiber.HeaderLocation, h.app.Config.App.WebURL+"/storage?connected="+entry.provider.Slug+"&status=ok")
	return c.SendStatus(fiber.StatusSeeOther)
}
