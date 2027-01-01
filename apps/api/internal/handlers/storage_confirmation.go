package handlers

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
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

const confirmationCSS = `
:root{color-scheme:light dark;--bg:#f8fafc;--card:#fff;--line:#e2e8f0;--edge:#cbd5e1;--text:#0f172a;--muted:#475569;--hover:#f1f5f9;--brand:#2563eb;--note:#eff6ff}
@media (prefers-color-scheme:dark){:root{--bg:#0b1120;--card:#0f172a;--line:#1e293b;--edge:#475569;--text:#f1f5f9;--muted:#a8b5c7;--hover:#1e293b;--brand:#60a5fa;--note:#172554}}
*{box-sizing:border-box;margin:0}
body{min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:24px 16px;background:var(--bg);color:var(--text);font:15px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}
main{width:100%;max-width:448px;padding:32px;background:var(--card);border:1px solid var(--line);border-radius:16px;box-shadow:0 8px 24px rgb(15 23 42/.08)}
svg{flex:none;fill:none;stroke:var(--brand);stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.brand{display:flex;align-items:center;gap:8px;margin-bottom:24px;font-weight:600}
h1{margin-bottom:8px;font-size:22px;line-height:1.3;font-weight:600}
p{color:var(--muted);overflow-wrap:anywhere}
.note{display:flex;gap:10px;margin:20px 0 24px;padding:12px;border-radius:10px;background:var(--note);color:var(--text);font-size:14px;line-height:1.5}
form{display:flex;gap:12px}
button,.btn-cancel{flex:1;display:flex;align-items:center;justify-content:center;min-height:44px;padding:0 16px;border:1px solid var(--edge);border-radius:10px;color:var(--text);font:inherit;font-weight:500;text-decoration:none;cursor:pointer}
.btn-cancel:hover{background:var(--hover)}
button{background:#2563eb;border-color:#2563eb;color:#fff}
button:hover{background:#1d4ed8}
:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
@media (max-width:480px){main{padding:24px}form{flex-direction:column}button,.btn-cancel{flex:none}}
`

var confirmationPage = template.Must(template.New("confirm").Parse(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Confirm storage connection</title>
<style>` + confirmationCSS + `</style>
</head>
<body>
<main>
<div class="brand"><svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 19a5 5 0 0 1-.6-9.96 6 6 0 0 1 11.5 1.02A4.5 4.5 0 0 1 17.5 19Z"/><path d="M9 13h6M9 16h6"/></svg>Cloudrive</div>
<h1>Confirm storage connection</h1>
<p>“{{.EmailOff}}{{.Name}}{{.EmailEnd}}” already uses this account in your organization. Continue connecting it here?</p>
<p class="note"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>An existing connection in this workspace will be refreshed.</p>
<form method="post" action="{{.Action}}"><input type="hidden" name="ticket" value="{{.Ticket}}"><button>Continue</button><a class="btn-cancel" href="{{.Cancel}}">Cancel</a></form>
</main>
</body>
</html>`))

// Allow only this exact stylesheet, so injected styles stay blocked.
var confirmationCSP = func() string {
	sum := sha256.Sum256([]byte(confirmationCSS))
	return "default-src 'none'; style-src 'sha256-" + base64.StdEncoding.EncodeToString(sum[:]) + "'; frame-ancestors 'none'; base-uri 'none'"
}()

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
	// html/template strips literal comments. Trust only the fixed Cloudflare markers.
	err = confirmationPage.Execute(&buf, map[string]any{
		"EmailOff": template.HTML("<!--email_off-->"),
		"EmailEnd": template.HTML("<!--/email_off-->"),
		"Name":     name,
		"Action":   "/v1/storage/oauth/" + entry.provider.Slug + "/confirm",
		"Ticket":   ticket,
		"Cancel":   h.app.Config.App.WebURL + "/storage",
	})
	if err != nil {
		return err
	}
	c.Set("Cache-Control", "no-store")
	c.Set("Referrer-Policy", "no-referrer")
	c.Set("Content-Security-Policy", confirmationCSP)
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
