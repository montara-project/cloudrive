package handlers

import (
	"cloudrive/api/internal/app"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/lib/provideroauth"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"

	"github.com/gofiber/fiber/v3"
)

type providerHandler struct {
	app *app.Application
}

func (h *providerHandler) repo() *repositories.ProviderRepository {
	return &h.app.Repositories.Provider
}

// List returns the provider catalog (Google Drive, OneDrive, Dropbox, ...)
// shown by the "connect a provider" UI.
func (h *providerHandler) List(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	var q dtos.ListQuery
	if err := lib.ValidateRequestQuery(c, &q); err != nil {
		return err
	}
	q.Clamp()

	params := listParams(q)

	providers, err := h.repo().List(c.Context(), params)
	if err != nil {
		return err
	}
	total, err := h.repo().Count(c.Context())
	if err != nil {
		return err
	}

	catalog := make([]catalogProvider, len(providers))
	for i, provider := range providers {
		catalog[i] = providerWithSetup(provider, ConnectorRegistry(h.app))
		if provider.Protocol == "local" {
			super, err := h.app.Repositories.User.IsSuperUser(c.Context(), userID)
			if err != nil {
				return err
			}
			catalog[i].ConnectRestricted = !super
		}
	}
	return dtos.List(c, catalog, dtos.ListMeta(int(total), q.Offset, q.Limit))
}

type catalogProvider struct {
	models.Provider
	ConnectRestricted bool        `json:"connect_restricted,omitempty"`
	OAuth             *oauthSetup `json:"oauth,omitempty"`
}

type oauthSetup struct {
	Configured  bool   `json:"configured"`
	RedirectURI string `json:"redirect_uri"`
}

func providerWithSetup(provider models.Provider, registry *connectors.Registry) catalogProvider {
	item := catalogProvider{Provider: provider}
	if registry != nil {
		if flow := registry.Flow(provider.Slug); flow != nil {
			item.OAuth = &oauthSetup{Configured: flow.Configured(), RedirectURI: provideroauth.RedirectURL(registry.AuthBaseURL, flow.Slug())}
		}
	}
	return item
}
