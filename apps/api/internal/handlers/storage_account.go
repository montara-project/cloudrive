package handlers

import (
	"context"
	"encoding/json"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/config"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type storageAccountHandler struct {
	app *app.Application
}

func (h *storageAccountHandler) repo() *repositories.StorageAccountRepository {
	return &h.app.Repositories.StorageAccount
}

// authorizeAccount loads the account and verifies the user belongs to its
// organization; when manage is true the user must be owner or admin.
func (h *storageAccountHandler) authorize(c fiber.Ctx, accountID, userID uuid.UUID, manage bool) (models.StorageAccount, error) {
	account, err := h.repo().Get(c.Context(), accountID)
	if err != nil {
		return models.StorageAccount{}, err
	}

	roles := []string{}
	if manage {
		roles = []string{"owner", "admin"}
	}

	if _, err := requireOrgMember(c.Context(), h.app, account.OrganizationID, userID, roles...); err != nil {
		return models.StorageAccount{}, err
	}

	return account, nil
}

// Connect stores a connected provider account. The credentials object (OAuth
// tokens or access keys) is encrypted by the repository before it is written;
// no decrypted value is ever persisted or returned by this API.
func (h *storageAccountHandler) Connect(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	req := &dtos.CreateStorageAccountRequest{}
	if err := lib.ValidateRequestBody(c, req); err != nil {
		return err
	}
	if req.WorkspaceID == uuid.Nil {
		return apperr.New(apperr.KindBadRequest, "workspace_id is required")
	}

	workspace, err := h.app.Repositories.Workspace.Get(c.Context(), req.WorkspaceID)
	if err != nil {
		return err
	}

	if _, err := requireOrgMember(c.Context(), h.app, workspace.OrganizationID, userID, "owner", "admin"); err != nil {
		return err
	}

	var provider models.Provider
	if req.ProviderID != uuid.Nil {
		provider, err = h.app.Repositories.Provider.Get(c.Context(), req.ProviderID)
	} else if req.ProviderSlug != "" {
		provider, err = h.app.Repositories.Provider.GetBySlug(c.Context(), req.ProviderSlug)
	} else {
		return apperr.New(apperr.KindBadRequest, "provider_id or provider_slug is required")
	}
	if err != nil {
		return err
	}
	if err = h.validateLocal(c.Context(), userID, provider, req.Credentials); err != nil {
		return err
	}

	account := models.StorageAccount{
		OrganizationID:    workspace.OrganizationID,
		WorkspaceID:       workspace.ID,
		ProviderID:        provider.ID,
		OwnerUserID:       userID,
		DisplayName:       req.DisplayName,
		ExternalAccountID: req.ExternalAccountID,
		Settings:          req.Settings,
		Status:            "active",
	}
	if req.AccountEmail != "" {
		account.AccountEmail = &req.AccountEmail
	}
	if account.ID, err = uuid.NewV7(); err != nil {
		return err
	}

	if !req.ConfirmDuplicate {
		if err = h.checkDuplicate(c, account, provider, req.Credentials); err != nil {
			return err
		}
	}
	err = validateStorageConfig(account, provider, req.Credentials, h.app.Config.Storage.AllowPrivateEndpoints)
	if err != nil {
		return err
	}
	err = h.repo().Create(c.Context(), account, req.Credentials)
	if err != nil {
		return err
	}
	h.app.AccountsChanged()

	// Re-read so the response carries the DB-set timestamps.
	account, err = h.repo().Get(c.Context(), account.ID)
	if err != nil {
		return err
	}
	return dtos.Created(c, account, "Storage account connected")
}

func (h *storageAccountHandler) readWorkspace(c fiber.Ctx, lq *dtos.ListStorageAccountsQuery) (uuid.UUID, error) {
	userID, err := currentUser(c)
	if err != nil {
		return uuid.Nil, err
	}

	if err := lib.ValidateRequestQuery(c, lq); err != nil {
		return uuid.Nil, apperr.New(apperr.KindBadRequest, "invalid storage query: %v", err)
	}
	wsID, err := uuid.Parse(lq.WorkspaceID)
	if err != nil {
		return uuid.Nil, apperr.New(apperr.KindBadRequest, "Invalid workspace_id")
	}

	workspace, err := h.app.Repositories.Workspace.Get(c.Context(), wsID)
	if err != nil {
		return uuid.Nil, err
	}

	if _, err := requireOrgMember(c.Context(), h.app, workspace.OrganizationID, userID); err != nil {
		return uuid.Nil, err
	}

	return wsID, nil
}

func (h *storageAccountHandler) Summary(c fiber.Ctx) error {
	wsID, err := h.readWorkspace(c, &dtos.ListStorageAccountsQuery{})
	if err != nil {
		return err
	}
	summary, err := h.repo().SummaryByWorkspace(c.Context(), wsID)
	if err != nil {
		return err
	}
	return dtos.OK(c, summary)
}

func (h *storageAccountHandler) List(c fiber.Ctx) error {
	var lq dtos.ListStorageAccountsQuery
	wsID, err := h.readWorkspace(c, &lq)
	if err != nil {
		return err
	}
	filter := repositories.StorageAccountFilter{WorkspaceID: wsID, Q: lq.Q, ProviderID: lq.ProviderID, Status: lq.Status}
	q := lq.ListQuery
	q.Clamp()

	params := listParams(q)

	accounts, err := h.repo().ListByWorkspaceFiltered(c.Context(), filter, params)
	if err != nil {
		return err
	}
	total, err := h.repo().CountByWorkspaceFiltered(c.Context(), filter)
	if err != nil {
		return err
	}

	if err = h.repo().DescribeSources(c.Context(), accounts); err != nil {
		return err
	}
	return dtos.List(c, accounts, dtos.ListMeta(int(total), q.Offset, q.Limit))
}

// Get returns one connected account (never its credentials).
func (h *storageAccountHandler) Get(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	accountID, err := pathID(c, "accountId", "Invalid account id")
	if err != nil {
		return err
	}

	account, err := h.authorize(c, accountID, userID, false)
	if err != nil {
		return err
	}

	return dtos.OK(c, account)
}

// Update changes the account's label, settings, or status. Requires owner or
// admin of the organization.
func (h *storageAccountHandler) Update(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	accountID, err := pathID(c, "accountId", "Invalid account id")
	if err != nil {
		return err
	}

	account, err := h.authorize(c, accountID, userID, true)
	if err != nil {
		return err
	}

	req := &dtos.UpdateStorageAccountRequest{}
	if err := lib.ValidateRequestBody(c, req); err != nil {
		return err
	}
	return h.edit(c, userID, account, *req, nil)
}

// Rotate accepts an optional edit so the new credentials are checked against
// the proposed settings and both changes are committed together.
func (h *storageAccountHandler) Rotate(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}
	id, err := pathID(c, "accountId", "Invalid account id")
	if err != nil {
		return err
	}
	account, err := h.authorize(c, id, userID, true)
	if err != nil {
		return err
	}
	req := &dtos.UpdateCredentialsRequest{}
	if err := lib.ValidateRequestBody(c, req); err != nil {
		return err
	}
	if len(req.Credentials) == 0 {
		return apperr.New(apperr.KindBadRequest, "Credentials are required")
	}
	return h.edit(c, userID, account, req.UpdateStorageAccountRequest, req.Credentials)
}

func (h *storageAccountHandler) edit(c fiber.Ctx, userID uuid.UUID, account models.StorageAccount, req dtos.UpdateStorageAccountRequest, replacement json.RawMessage) error {
	ctx := c.Context()
	p, err := h.app.Repositories.Provider.Get(ctx, account.ProviderID)
	if err != nil {
		return err
	}
	if req.DisplayName != "" {
		account.DisplayName = req.DisplayName
	}
	if req.Status != "" {
		account.Status = req.Status
	}
	if len(req.Settings) > 0 {
		account.Settings = req.Settings
	}
	raw := replacement
	if raw == nil && (p.Protocol == "local" || p.Protocol == "s3_compatible" || len(req.Settings) > 0 && p.Protocol == "smb") {
		raw, err = h.repo().Credentials(ctx, account.ID)
		if err != nil {
			return err
		}
	}
	if err = h.validateLocal(ctx, userID, p, raw); err != nil {
		return err
	}
	if !req.ConfirmDuplicate {
		if err = h.checkDuplicate(c, account, p, raw); err != nil {
			return err
		}
	}
	if replacement != nil || len(req.Settings) > 0 {
		err = validateStorageConfig(account, p, raw, h.app.Config.Storage.AllowPrivateEndpoints)
		if err != nil {
			return err
		}
	}
	if replacement != nil {
		err = h.repo().Rotate(ctx, account.ID, replacement, &account)
	} else {
		err = h.repo().Update(ctx, account)
	}
	if err != nil {
		return err
	}
	h.app.AccountsChanged()
	if replacement != nil {
		return dtos.Message(c, fiber.StatusOK, "Credentials updated")
	}
	account, err = h.repo().Get(ctx, account.ID)
	if err != nil {
		return err
	}
	return dtos.OK(c, account)
}

// Disconnect soft-deletes the account. Requires owner or admin of the
// organization.
func (h *storageAccountHandler) Disconnect(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	accountID, err := pathID(c, "accountId", "Invalid account id")
	if err != nil {
		return err
	}

	if _, err := h.authorize(c, accountID, userID, true); err != nil {
		return err
	}

	if err := h.repo().Delete(c.Context(), accountID); err != nil {
		return err
	}
	h.app.AccountsChanged()
	if h.app.Connectors != nil {
		h.app.Connectors.Forget(accountID)
	}
	return dtos.Message(c, fiber.StatusOK, "Storage account disconnected")
}

// Both callers already require organization owner/admin. Only a server
// super user may assign or change the filesystem directory in the vault.
func (h *storageAccountHandler) validateLocal(ctx context.Context, userID uuid.UUID, provider models.Provider, raw json.RawMessage) error {
	if provider.Protocol != "local" {
		return nil
	}
	if !provider.IsActive || config.LocalStorageRoot() == "" {
		return apperr.ErrForbidden
	}
	super, err := h.app.Repositories.User.IsSuperUser(ctx, userID)
	if err != nil {
		return err
	}
	if !super {
		return apperr.ErrForbidden
	}
	var creds connectors.Credentials
	if json.Unmarshal(raw, &creds) != nil {
		return apperr.New(apperr.KindBadRequest, "Invalid Local credentials")
	}
	if _, err := connectors.NewLocalConnector(creds); err != nil {
		return apperr.New(apperr.KindBadRequest, "Choose an existing relative subfolder without symbolic links")
	}
	return nil
}

func validateStorageConfig(a models.StorageAccount, p models.Provider, raw []byte, allowPrivate bool) error {
	if !connectors.ValidSettings(p.Protocol, a.Settings) {
		return apperr.New(apperr.KindBadRequest, "Invalid settings. Use a JSON object with non-secret options and a valid root folder.")
	}
	if p.Protocol == "s3_compatible" && raw != nil {
		var creds struct {
			Endpoint string `json:"endpoint"`
		}
		if json.Unmarshal(raw, &creds) == nil && connectors.LiteralEndpointBlocked(creds.Endpoint, allowPrivate) {
			return apperr.New(apperr.KindBadRequest, "Endpoint address is not allowed. Use a public S3 endpoint; the server may allow private ones.")
		}
	}
	if p.Protocol == "smb" && raw != nil {
		var creds struct {
			Host string `json:"host"`
		}
		if json.Unmarshal(raw, &creds) == nil && connectors.LiteralEndpointBlocked(creds.Host, allowPrivate) {
			return apperr.New(apperr.KindBadRequest, "Host address is not allowed. Use a public SMB host; the server may allow private ones.")
		}
	}
	if raw != nil && !connectors.ValidStaticConfig(p.Protocol, connectors.AccountInput{ID: a.ID, Settings: a.Settings, AllowPrivateEndpoints: allowPrivate}, raw) {
		return apperr.New(apperr.KindBadRequest, "Check the complete credentials and settings for this provider.")
	}
	return nil
}

func (h *storageAccountHandler) checkDuplicate(c fiber.Ctx, a models.StorageAccount, p models.Provider, raw []byte) error {
	if p.Protocol == "local" {
		var local struct{ Subfolder string }
		if json.Unmarshal(raw, &local) == nil {
			a.ExternalAccountID = local.Subfolder
		}
	}
	name, err := h.repo().DuplicateSource(c.Context(), a, p.Protocol, raw)
	if err != nil {
		return err
	}
	if name != "" {
		return apperr.New(apperr.KindConflict, "Duplicate source: %q already points to this storage in your organization. Continue anyway?", name)
	}
	return nil
}
