package handlers

import (
	"errors"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// TestConnection exercises unsaved S3 credentials with one read-only listing.
// It creates nothing and needs the same owner/admin permission as connecting.
func (h *storageAccountHandler) TestConnection(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}
	req := &dtos.TestStorageAccountRequest{}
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
	if provider.Protocol != "s3_compatible" {
		return apperr.New(apperr.KindBadRequest, "Connection testing is only available for S3-compatible providers.")
	}
	account := models.StorageAccount{Settings: req.Settings}
	if err := validateStorageConfig(account, provider, req.Credentials, h.app.Config.Storage.AllowPrivateEndpoints); err != nil {
		return err
	}
	// Errors.Is reaches the blocked sentinel through transport wrapping.
	err = connectors.TestS3Connection(c.Context(), connectors.AccountInput{
		Settings:              req.Settings,
		AllowPrivateEndpoints: h.app.Config.Storage.AllowPrivateEndpoints,
	}, req.Credentials)
	if err != nil {
		return s3TestFailure(err)
	}
	return dtos.Response(c, fiber.StatusOK, fiber.Map{"ok": true}, nil, "Connection successful")
}

func s3TestFailure(err error) error {
	// Messages stay generic: provider errors can echo request details.
	switch {
	case errors.Is(err, connectors.ErrS3TestInvalidBucket):
		return apperr.New(apperr.KindBadRequest, "Invalid bucket name. Remove spaces, slashes and other invalid characters.")
	case errors.Is(err, connectors.ErrEndpointBlocked):
		return apperr.New(apperr.KindBadGateway, "Endpoint address is not allowed. Use a public S3 endpoint; the server may allow private ones.")
	case errors.Is(err, connectors.ErrS3TestBucketNotFound):
		return apperr.New(apperr.KindBadGateway, "Bucket not found. Check the bucket name.")
	case errors.Is(err, connectors.ErrS3TestAccessDenied):
		return apperr.New(apperr.KindBadGateway, "Access denied. Check the access key and secret key and that they can list this bucket.")
	case errors.Is(err, connectors.ErrS3TestSignature):
		return apperr.New(apperr.KindBadGateway, "Request rejected. Check the region and access keys and the server clock.")
	case errors.Is(err, connectors.ErrS3TestTLS):
		return apperr.New(apperr.KindBadGateway, "Secure connection failed. Check the certificate, or use an http:// endpoint if this server only speaks HTTP.")
	case errors.Is(err, connectors.ErrS3TestInvalidReply):
		return apperr.New(apperr.KindBadGateway, "Endpoint did not return an S3 bucket listing. Check that the endpoint points to an S3 service.")
	case errors.Is(err, connectors.ErrS3TestUnreachable):
		return apperr.New(apperr.KindBadGateway, "Endpoint unreachable. Check the endpoint address and network.")
	default:
		return apperr.New(apperr.KindBadGateway, "Connection failed. Check the endpoint, bucket and credentials.")
	}
}
