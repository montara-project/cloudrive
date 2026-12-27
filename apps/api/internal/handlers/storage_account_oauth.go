package handlers

import (
	"context"
	"encoding/json"
	"net/url"
	"sync"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/lib/provideroauth"
	"cloudrive/api/internal/models"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// consumedStates records the nonces of processed OAuth connect states so a
// leaked state cannot be replayed within its TTL. Process-local: a restart
// forgets them, but Verify expires states after ten minutes regardless.
var consumedStates = struct {
	sync.Mutex
	seen map[string]time.Time
}{seen: map[string]time.Time{}}

// consumeStateOnce marks a state nonce as used and reports whether this call
// was the first. Expired entries are dropped opportunistically.
func consumeStateOnce(nonce string, now time.Time) bool {
	const ttl = 15 * time.Minute

	consumedStates.Lock()
	defer consumedStates.Unlock()
	for n, exp := range consumedStates.seen {
		if now.After(exp) {
			delete(consumedStates.seen, n)
		}
	}
	if _, taken := consumedStates.seen[nonce]; taken {
		return false
	}
	consumedStates.seen[nonce] = now.Add(ttl)
	return true
}

type storageAccountOAuthHandler struct {
	pending pendingConnections
	usage   connectors.S3UsageCache
	app     *app.Application
}

// Authorize starts the OAuth connect flow: it verifies the caller may manage
// the workspace, checks the provider exists and is configured, and returns
// the provider consent URL with a signed state the callback will verify.
func (h *storageAccountOAuthHandler) Authorize(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	slug := c.Params("provider_slug")
	req := &dtos.AuthorizeStorageOAuthRequest{}
	if err := lib.ValidateRequestBody(c, req); err != nil {
		return err
	}
	wsID, err := uuid.Parse(req.WorkspaceID)
	if err != nil {
		return apperr.New(apperr.KindBadRequest, "Invalid workspace_id")
	}

	workspace, err := h.app.Repositories.Workspace.Get(c.Context(), wsID)
	if err != nil {
		return err
	}
	if _, err := requireOrgMember(c.Context(), h.app, workspace.OrganizationID, userID, "owner", "admin"); err != nil {
		return err
	}

	provider, err := h.app.Repositories.Provider.GetBySlug(c.Context(), slug)
	if err != nil {
		return err
	}
	if provider.Protocol != "oauth2_cloud" {
		return apperr.New(apperr.KindBadRequest, "Provider does not support OAuth connect")
	}

	flow := ConnectorRegistry(h.app).Flow(slug)
	if flow == nil || !flow.Configured() {
		return apperr.New(apperr.KindBadRequest, "Provider OAuth is not configured on the server")
	}

	state, err := oauthSession(h.app).Issue(wsID.String(), userID.String(), slug)
	if err != nil {
		return err
	}

	return dtos.OK(c, fiber.Map{
		"provider":          slug,
		"authorization_url": flow.AuthorizationURL(state),
		"state":             state,
		"redirect_uri":      provideroauth.RedirectURL(h.app.Config.Auth.BaseURL, slug),
	})
}

// Callback completes the flow: verify state, exchange the code, fetch and
// verify the provider profile, then upsert the storage account + vault row.
// Responses are redirects to WEB_URL; the state HMAC is the only
// protection on this unauthenticated endpoint.
func (h *storageAccountOAuthHandler) Callback(c fiber.Ctx) error {
	slug := c.Params("provider_slug")
	webURL := h.app.Config.App.WebURL

	redirectErr := func(reason string) error {
		c.Set(fiber.HeaderLocation, webURL+"/storage?connected="+url.QueryEscape(slug)+"&status=error&reason="+url.QueryEscape(reason))
		return c.SendStatus(fiber.StatusFound)
	}

	state := c.Query("state")
	if state == "" || c.Query("error") != "" {
		return redirectErr("consent_failed")
	}

	payload, err := oauthSession(h.app).Verify(state, slug)
	if err != nil {
		return redirectErr("invalid_state")
	}

	// Single-use: a signed state that leaks (logs, Referer) must not be
	// replayable within its TTL.
	if !consumeStateOnce(payload.Nonce, time.Now()) {
		return redirectErr("invalid_state")
	}

	flow := ConnectorRegistry(h.app).Flow(slug)
	if flow == nil || !flow.Configured() {
		return redirectErr("provider_not_configured")
	}

	code := c.Query("code")
	if code == "" {
		return redirectErr("missing_code")
	}

	creds, profile, err := flow.Exchange(c.Context(), code)
	if err != nil {
		h.app.Logger.Error("provider oauth exchange failed", "provider", slug, "error", err)
		return redirectErr("exchange_failed")
	}

	workspaceID, err := uuid.Parse(payload.WorkspaceID)
	if err != nil {
		return redirectErr("invalid_state")
	}
	userID, err := uuid.Parse(payload.UserID)
	if err != nil {
		return redirectErr("invalid_state")
	}

	workspace, err := h.app.Repositories.Workspace.Get(c.Context(), workspaceID)
	if err != nil {
		return redirectErr("workspace_not_found")
	}

	// The state was issued by an owner/admin up to ten minutes ago; re-verify
	// the user still belongs to the organization before writing anything.
	if _, err := requireOrgMember(c.Context(), h.app, workspace.OrganizationID, userID, "owner", "admin"); err != nil {
		return redirectErr("forbidden")
	}

	provider, err := h.app.Repositories.Provider.GetBySlug(c.Context(), slug)
	if err != nil {
		return redirectErr("provider_not_found")
	}

	candidate := models.StorageAccount{OrganizationID: workspace.OrganizationID, ProviderID: provider.ID, ExternalAccountID: provideroauth.ExternalAccountID(provider.Slug, profile.Identifier)}
	name, err := h.app.Repositories.StorageAccount.DuplicateSource(c.Context(), candidate, provider.Protocol, nil)
	if err != nil {
		return redirectErr("persist_failed")
	}
	if name != "" {
		return h.prompt(c, name, pendingOAuth{workspace: workspace.ID, user: userID, provider: provider, profile: profile}, credentialsMap(creds))
	}
	if err := h.upsertConnectedAccount(c.Context(), workspace, provider, userID, credentialsMap(creds), profile); err != nil {
		h.app.Logger.Error("provider oauth connect failed", "provider", slug, "error", err)
		return redirectErr("persist_failed")
	}
	h.app.AccountsChanged()

	c.Set(fiber.HeaderLocation, webURL+"/storage?connected="+url.QueryEscape(slug)+"&status=ok")
	return c.SendStatus(fiber.StatusFound)
}

// upsertConnectedAccount writes or refreshes the (workspace, provider,
// external account) row and re-seals its credentials in one transaction
// through the repository's Create (insert + vault upsert) or Rotate path.
func (h *storageAccountOAuthHandler) upsertConnectedAccount(
	ctx context.Context,
	workspace models.Workspace,
	provider models.Provider,
	userID uuid.UUID,
	creds connectors.Credentials,
	profile provideroauth.Profile,
) error {
	externalID := provideroauth.ExternalAccountID(provider.Slug, profile.Identifier)

	existing, err := h.app.Repositories.StorageAccount.GetByExternalAccount(ctx, workspace.ID, provider.ID, externalID)
	if err != nil && !isNotFound(err) {
		return err
	}

	settings := buildAccountSettings(provider.Slug, profile)

	if existing.ID != uuid.Nil {
		// Reconnect: refresh credentials, quota-driven settings, and flip the
		// status back to active.
		var merged map[string]any
		if json.Unmarshal(existing.Settings, &merged) == nil && merged != nil {
			for k, v := range profile.Extra {
				merged[k] = v
			}
			settings, err = json.Marshal(merged)
			if err != nil {
				return err
			}
		}
		existing.Settings = settings
		existing.Status = "active"
		if profile.Email != "" {
			existing.AccountEmail = &profile.Email
		}
		return h.app.Repositories.StorageAccount.Rotate(ctx, existing.ID, marshalCredentials(creds), &existing)
	}

	account := models.StorageAccount{
		OrganizationID:    workspace.OrganizationID,
		WorkspaceID:       workspace.ID,
		ProviderID:        provider.ID,
		OwnerUserID:       userID,
		DisplayName:       displayName(provider.Name, profile),
		ExternalAccountID: externalID,
		Settings:          settings,
		Status:            "active",
	}
	if profile.Email != "" {
		account.AccountEmail = &profile.Email
	}
	if account.ID, err = uuid.NewV7(); err != nil {
		return err
	}

	return h.app.Repositories.StorageAccount.Create(ctx, account, marshalCredentials(creds))
}

// marshalCredentials encodes the credential payload as the JSON document the
// vault seals: the flow's Credentials struct from connect/refresh, or the
// JSON-shaped map parsed from the vault. Field names match what connectors
// parse back.
func marshalCredentials(creds any) []byte {
	raw, err := json.Marshal(creds)
	if err != nil {
		return []byte("{}")
	}
	return raw
}

// credentialsMap flattens flow credentials into the JSON-shaped map the
// vault stores (and connectors later parse back via Credentials helpers).
func credentialsMap(c provideroauth.Credentials) connectors.Credentials {
	raw, err := json.Marshal(c)
	if err != nil {
		return connectors.Credentials{}
	}
	out := connectors.Credentials{}
	_ = json.Unmarshal(raw, &out)
	return out
}

// buildAccountSettings merges the profile extras (drive_id, display_name,
// ...) into the account settings so connectors can resolve them without
// decrypting credentials.
func buildAccountSettings(slug string, profile provideroauth.Profile) json.RawMessage {
	settings := map[string]any{}
	for k, v := range profile.Extra {
		settings[k] = v
	}
	raw, err := json.Marshal(settings)
	if err != nil {
		return nil
	}
	return raw
}

func displayName(providerName string, profile provideroauth.Profile) string {
	if profile.Email != "" {
		return providerName + " — " + profile.Email
	}
	return providerName
}

// Refresh forces a token refresh through the OAuth manager: the rotated
// credentials are re-sealed into the vault, and the manager's per-account
// singleflight keeps it from racing the gateway's just-in-time refreshes.
func (h *storageAccountOAuthHandler) Refresh(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	accountID, err := pathID(c, "accountId", "Invalid account id")
	if err != nil {
		return err
	}

	account, slug, err := h.authorizeProviderAccount(c, accountID, userID, true)
	if err != nil {
		return err
	}

	renewed, err := h.app.OAuth.RefreshNow(c.Context(), account.ID, slug)
	if err != nil {
		h.app.Logger.Error("provider oauth refresh failed", "account", account.ID, "error", err)
		return apperr.New(apperr.KindBadGateway, "Token refresh failed; check the account's connection")
	}

	// A manual refresh that succeeded re-activates an expired account: the
	// operator just proved the stored refresh token still works.
	if account.Status != "active" {
		if err := h.app.Repositories.StorageAccount.UpdateStatus(c.Context(), account.ID, "active"); err != nil {
			return err
		}
	}

	return dtos.OK(c, fiber.Map{
		"status":     "refreshed",
		"expires_at": renewed.ExpiresAt,
	})
}

func (h *storageAccountOAuthHandler) saveUsage(ctx context.Context, a models.StorageAccount, u models.StorageAccountUsage) {
	if err := h.app.Repositories.StorageAccount.UpsertUsage(ctx, a, u); err != nil {
		h.app.Logger.Error("storage usage snapshot failed", "account", a.ID, "error", err)
	}
}

// Quota returns the provider-reported storage quota for one account.
func (h *storageAccountOAuthHandler) Quota(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	accountID, err := pathID(c, "accountId", "Invalid account id")
	if err != nil {
		return err
	}

	account, slug, err := h.authorizeProviderAccount(c, accountID, userID, false)
	if err != nil {
		return err
	}

	if slug == "s3_compatible" {
		conn, err := ConnectorRegistry(h.app).For(c.Context(), connectors.AccountInput{ID: account.ID, Settings: account.Settings}, slug, slug)
		if err != nil {
			return dtos.OK(c, connectors.S3Usage{Unavailable: true})
		}
		result := h.usage.Get(account.ID.String()+account.UpdatedAt.UTC().Format(time.RFC3339Nano), conn)
		if !result.Pending && !result.Unavailable {
			h.saveUsage(c.Context(), account, models.StorageAccountUsage{UsedBytes: result.Used, Partial: result.Partial})
		}
		return dtos.OK(c, result)
	}
	if slug == "local" {
		conn, err := ConnectorRegistry(h.app).For(c.Context(), connectors.AccountInput{ID: account.ID}, "local", slug)
		if err != nil {
			return apperr.New(apperr.KindBadGateway, "Local storage unavailable")
		}
		quota, ok := conn.(interface {
			Quota() (uint64, uint64, string, error)
		})
		if !ok {
			return driveError(connectors.ErrNotSupported)
		}
		total, used, group, err := quota.Quota()
		if err != nil {
			return apperr.New(apperr.KindBadGateway, "Local quota unavailable")
		}
		capacity := int64(total)
		h.saveUsage(c.Context(), account, models.StorageAccountUsage{UsedBytes: int64(used), TotalBytes: &capacity, QuotaGroup: &group})
		return dtos.OK(c, fiber.Map{"total_bytes": total, "used_bytes": used, "quota_group": group})
	}
	// The manager refreshes just-in-time, so the profile call always runs on
	// a token that is fresh or impossible to refresh (no configured flow).
	flow := ConnectorRegistry(h.app).Flow(slug)
	if flow == nil || !flow.Configured() {
		return apperr.New(apperr.KindBadRequest, "Provider OAuth is not configured on the server")
	}
	ctx, cancel := context.WithTimeout(c.Context(), 15*time.Second)
	defer cancel()
	creds, err := h.app.OAuth.EnsureFresh(ctx, account.ID, slug)
	if err != nil {
		h.app.Logger.Error("provider quota token refresh failed", "account", account.ID, "error", err)
		return apperr.New(apperr.KindBadGateway, "Provider quota fetch failed")
	}

	// EnsureFresh can rotate credentials and advance updated_at.
	revision, revisionErr := h.app.Repositories.StorageAccount.Get(ctx, account.ID)
	profile, err := flow.Profile(ctx, creds)
	if err != nil {
		h.app.Logger.Error("provider quota fetch failed", "account", account.ID, "error", err)
		return apperr.New(apperr.KindBadGateway, "Provider quota fetch failed")
	}

	if revisionErr != nil {
		h.app.Logger.Error("storage usage revision unavailable", "account", account.ID, "error", revisionErr)
	} else if revision.ExternalAccountID == account.ExternalAccountID && revision.ProviderID == account.ProviderID && revision.WorkspaceID == account.WorkspaceID {
		usage := models.StorageAccountUsage{UsedBytes: profile.UsedBytes}
		if profile.TotalBytes > 0 {
			usage.TotalBytes = &profile.TotalBytes
		}
		h.saveUsage(c.Context(), revision, usage)
	}
	return dtos.OK(c, fiber.Map{
		"total_bytes": profile.TotalBytes,
		"used_bytes":  profile.UsedBytes,
	})
}

// authorizeProviderAccount loads the account and enforces membership; manage
// restricts to owner/admin. Non-OAuth accounts are eligible only for supported quota reads.
// Returns the provider slug so no shared handler field carries per-request
// state (the handler is a singleton).
func (h *storageAccountOAuthHandler) authorizeProviderAccount(c fiber.Ctx, accountID, userID uuid.UUID, manage bool) (models.StorageAccount, string, error) {
	account, err := h.app.Repositories.StorageAccount.Get(c.Context(), accountID)
	if err != nil {
		return models.StorageAccount{}, "", err
	}

	roles := []string{}
	if manage {
		roles = []string{"owner", "admin"}
	}
	if _, err := requireOrgMember(c.Context(), h.app, account.OrganizationID, userID, roles...); err != nil {
		return models.StorageAccount{}, "", err
	}

	_, provider, err := h.app.Repositories.StorageAccount.GetWithProvider(c.Context(), accountID)
	if err != nil {
		return models.StorageAccount{}, "", err
	}
	if !manage && provider.Protocol == provider.Slug && (provider.Slug == "s3_compatible" || provider.Slug == "local") {
		if account.Status != "active" || account.DeletedAt != nil || !provider.IsActive || provider.DeletedAt != nil {
			return models.StorageAccount{}, "", apperr.ErrNotFound
		}
		return account, provider.Slug, nil
	}
	if provider.Protocol != "oauth2_cloud" {
		return models.StorageAccount{}, "", apperr.New(apperr.KindBadRequest, "account is not an OAuth provider account")
	}

	return account, provider.Slug, nil
}
