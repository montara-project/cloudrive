package handlers

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"strings"

	"cloudrive/api/internal/config"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/models"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// The connect flow gives another app its own bucket and key after the user
// agrees. See docs/connect.md.

func (h *s3GatewayHandler) connectApp(clientID, redirectURI string) (config.ConnectApp, error) {
	registered, ok := h.app.Config.ConnectApp(clientID, redirectURI)
	if !ok {
		return config.ConnectApp{}, apperr.New(apperr.KindBadRequest, "This app is not registered with Cloudrive")
	}
	if len(h.app.Config.S3.PublicGateway()) == 0 {
		return config.ConnectApp{}, apperr.New(apperr.KindConflict, "The S3 gateway is not available on this server")
	}
	return registered, nil
}

// ConnectApp names the app that asks for access, or refuses an unknown one.
// The web app redirects only to an address this has accepted.
func (h *s3GatewayHandler) ConnectApp(c fiber.Ctx) error {
	registered, err := h.connectApp(c.Query("client_id"), c.Query("redirect_uri"))
	if err != nil {
		return err
	}
	return dtos.OK(c, fiber.Map{"name": registered.Name, "folder": registered.RootPrefix()})
}

// ConnectAuthorize records the user's consent and returns a one-time code.
func (h *s3GatewayHandler) ConnectAuthorize(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}
	req := &dtos.ConnectAuthorizeRequest{}
	if err := lib.ValidateRequestBody(c, req); err != nil {
		return err
	}
	registered, err := h.connectApp(req.ClientID, req.RedirectURI)
	if err != nil {
		return err
	}
	if _, err := h.authorizeWorkspace(c, req.WorkspaceID, userID); err != nil {
		return err
	}
	folder := strings.TrimSuffix(registered.RootPrefix(), "/")
	if err := h.checkBucketAccount(c.Context(), req.WorkspaceID, req.StorageAccountID, folder); err != nil {
		return err
	}

	code := randomToken(32)
	err = h.app.Repositories.ConnectGrant.Create(c.Context(), models.ConnectGrant{
		ClientID:         req.ClientID,
		RedirectURI:      req.RedirectURI,
		CodeChallenge:    req.CodeChallenge,
		UserID:           userID,
		WorkspaceID:      req.WorkspaceID,
		StorageAccountID: req.StorageAccountID,
	}, code)
	if err != nil {
		return err
	}
	c.Set(fiber.HeaderCacheControl, "no-store")
	return dtos.OK(c, fiber.Map{"code": code})
}

// ConnectToken trades a code for a bucket and a key that opens only it. The
// app calls it without a session: the code and its PKCE verifier are the proof.
func (h *s3GatewayHandler) ConnectToken(c fiber.Ctx) error {
	req := &dtos.ConnectTokenRequest{}
	if err := lib.ValidateRequestBody(c, req); err != nil {
		return err
	}
	registered, err := h.connectApp(req.ClientID, req.RedirectURI)
	if err != nil {
		return err
	}

	expired := apperr.New(apperr.KindBadRequest, "The code is invalid or has expired. Connect again.")
	grant, err := h.app.Repositories.ConnectGrant.Take(c.Context(), req.Code)
	if isNotFound(err) {
		return expired
	}
	if err != nil {
		return err
	}
	if grant.ClientID != req.ClientID || grant.RedirectURI != req.RedirectURI || !verifies(req.CodeVerifier, grant.CodeChallenge) {
		return expired
	}

	// The user may have lost access since they agreed.
	workspace, err := h.authorizeWorkspace(c, grant.WorkspaceID, grant.UserID)
	if err != nil {
		return err
	}
	if err := h.checkBucketAccount(c.Context(), grant.WorkspaceID, grant.StorageAccountID, ""); err != nil {
		return err
	}
	bucket, err := h.connectedBucket(c.Context(), registered, workspace, grant)
	if err != nil {
		return err
	}
	if err := h.app.Repositories.S3Credential.DeleteUnused(c.Context(), bucket.ID, grant.UserID); err != nil {
		return err
	}
	limit := uuid.NullUUID{UUID: bucket.ID, Valid: true}
	credential, secret, err := h.issueCredential(c.Context(), workspace, grant.UserID, registered.Name, limit)
	if err != nil {
		return err
	}

	gateway := h.app.Config.S3.PublicGateway()
	c.Set(fiber.HeaderCacheControl, "no-store")
	return dtos.OK(c, dtos.ConnectTokenResponse{
		Endpoint:        gateway["endpoint"],
		Region:          gateway["region"],
		Bucket:          bucket.Name,
		AccessKeyID:     credential.AccessKeyID,
		SecretAccessKey: secret,
	})
}

// connectedBucket reuses the bucket of an earlier connection or makes one.
func (h *s3GatewayHandler) connectedBucket(ctx context.Context, registered config.ConnectApp, workspace models.Workspace, grant models.ConnectGrant) (models.S3Bucket, error) {
	wanted := models.S3Bucket{
		OrganizationID:   workspace.OrganizationID,
		WorkspaceID:      workspace.ID,
		StorageAccountID: uuid.NullUUID{UUID: grant.StorageAccountID, Valid: true},
		RootPrefix:       registered.RootPrefix(),
		CreatedBy:        grant.UserID,
	}
	found, err := h.repo().FindConnected(ctx, wanted)
	if !isNotFound(err) {
		return found, err
	}

	// Bucket names are shared by all workspaces, so the name is random.
	suffix := make([]byte, 8)
	if _, err := rand.Read(suffix); err != nil {
		return models.S3Bucket{}, err
	}
	wanted.Name = registered.ClientID + "-" + hex.EncodeToString(suffix)
	if wanted.ID, err = uuid.NewV7(); err != nil {
		return models.S3Bucket{}, err
	}
	return wanted, h.repo().Create(ctx, wanted)
}

// verifies reports whether the verifier hashes to the PKCE S256 challenge.
func verifies(verifier, challenge string) bool {
	digest := sha256.Sum256([]byte(verifier))
	got := base64.RawURLEncoding.EncodeToString(digest[:])
	return subtle.ConstantTimeCompare([]byte(got), []byte(challenge)) == 1
}
