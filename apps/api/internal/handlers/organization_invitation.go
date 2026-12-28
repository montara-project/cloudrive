package handlers

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"strings"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/resend/resend-go/v4"
)

// invitationExpiresIn is how long a pending invitation stays acceptable.
const invitationExpiresIn = 7 * 24 * time.Hour

type organizationInvitationHandler struct {
	app *app.Application
}

func (h *organizationInvitationHandler) repo() *repositories.OrganizationInvitationRepository {
	return &h.app.Repositories.OrganizationInvitation
}

// Create invites an email address to join the organization. Requires owner or
// admin. The token is the secret carried by the invitation link.
func (h *organizationInvitationHandler) Create(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	orgID, err := pathID(c, "orgId", "Invalid organization id")
	if err != nil {
		return err
	}

	if _, err := requireOrgMember(c.Context(), h.app, orgID, userID, "owner", "admin"); err != nil {
		return err
	}

	req := &dtos.CreateInvitationRequest{}
	if err := lib.ValidateRequestBody(c, req); err != nil {
		return err
	}
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	if req.Role == "" {
		req.Role = "member"
	}

	// Inviting someone who is already a member is a conflict, not a new row.
	if user, err := h.app.Repositories.User.GetByEmail(c.Context(), req.Email); err == nil {
		if _, memberErr := h.app.Repositories.OrganizationMember.Get(c.Context(), orgID, user.ID); memberErr == nil {
			return apperr.New(apperr.KindConflict, "User is already a member of this organization")
		}
	}

	token := make([]byte, 32)
	if _, err := rand.Read(token); err != nil {
		return err
	}

	invitation := models.OrganizationInvitation{
		OrganizationID: orgID,
		Email:          req.Email,
		Role:           req.Role,
		Status:         "pending",
		Token:          hex.EncodeToString(token),
		InvitedBy:      userID,
		ExpiresAt:      time.Now().Add(invitationExpiresIn),
	}
	if invitation.ID, err = uuid.NewV7(); err != nil {
		return err
	}

	if err := h.repo().Create(c.Context(), invitation); err != nil {
		return err
	}

	// Re-read so the response carries the DB-set timestamps.
	invitation, err = h.repo().Get(c.Context(), invitation.ID)
	if err != nil {
		return err
	}
	invitation.Token = hex.EncodeToString(token)
	c.Set("Cache-Control", "no-store")
	sent := false
	cfg := h.app.Config
	if cfg.Resend.Enabled() {
		ctx, cancel := context.WithTimeout(c.Context(), 5*time.Second)
		defer cancel()
		_, err := resend.NewClient(cfg.Resend.ApiKey).Emails.SendWithContext(ctx, &resend.SendEmailRequest{
			From: cfg.Resend.FromEmail, To: []string{invitation.Email}, Subject: "Cloudrive organization invitation",
			Text: "Sign in with this email address to join as " + invitation.Role + ". This link expires in seven days.\n" + cfg.App.WebURL + "/invite#" + invitation.Token,
		})
		sent = err == nil
	}
	return dtos.Created(c, struct {
		models.OrganizationInvitation
		EmailSent bool `json:"email_sent"`
	}{invitation, sent}, "Invitation created")
}

// Accept uses the authenticated account, never an email supplied by the caller.
func (h *organizationInvitationHandler) Accept(c fiber.Ctx) error {
	uid, err := currentUser(c)
	if err != nil {
		return err
	}
	var req struct {
		Token string `json:"token"`
	}
	if err := c.Bind().Body(&req); err != nil || len(req.Token) != 64 {
		return apperr.New(apperr.KindBadRequest, "Invalid invitation token")
	}
	member, err := h.repo().Accept(c.Context(), req.Token, uid)
	if err != nil {
		return err
	}
	return dtos.OK(c, member)
}

// List returns invitations without their secret tokens.
func (h *organizationInvitationHandler) List(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	orgID, err := pathID(c, "orgId", "Invalid organization id")
	if err != nil {
		return err
	}

	if _, err := requireOrgMember(c.Context(), h.app, orgID, userID, "owner", "admin"); err != nil {
		return err
	}

	var q dtos.ListQuery
	if err := lib.ValidateRequestQuery(c, &q); err != nil {
		return err
	}
	q.Clamp()

	params := listParams(q)

	invitations, err := h.repo().ListByOrganization(c.Context(), orgID, params)
	if err != nil {
		return err
	}
	total, err := h.repo().CountByOrganization(c.Context(), orgID)
	if err != nil {
		return err
	}

	for i := range invitations {
		invitations[i].Token = ""
		if invitations[i].Status == "pending" && !invitations[i].ExpiresAt.After(time.Now()) {
			invitations[i].Status = "expired"
		}
	}

	return dtos.List(c, invitations, dtos.ListMeta(int(total), q.Offset, q.Limit))
}

// Only the recipient can accept, via Accept.
func (h *organizationInvitationHandler) UpdateStatus(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	orgID, err := pathID(c, "orgId", "Invalid organization id")
	if err != nil {
		return err
	}

	invitationID, err := pathID(c, "invitationId", "Invalid invitation id")
	if err != nil {
		return err
	}

	if _, err := requireOrgMember(c.Context(), h.app, orgID, userID, "owner", "admin"); err != nil {
		return err
	}

	req := &dtos.UpdateInvitationRequest{}
	if err := lib.ValidateRequestBody(c, req); err != nil {
		return err
	}

	// Keep the invitation inside this organization: a mismatched pair is a 404.
	invitation, err := h.repo().Get(c.Context(), invitationID)
	if err != nil {
		return err
	}
	if invitation.OrganizationID != orgID {
		return apperr.New(apperr.KindNotFound, "Invitation not found")
	}

	if err := h.repo().UpdateStatus(c.Context(), invitationID, req.Status); err != nil {
		return err
	}

	invitation.Token = ""
	invitation.Status = req.Status
	return dtos.OK(c, invitation)
}

// Delete removes an invitation outright. Requires owner or admin.
func (h *organizationInvitationHandler) Delete(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	orgID, err := pathID(c, "orgId", "Invalid organization id")
	if err != nil {
		return err
	}

	invitationID, err := pathID(c, "invitationId", "Invalid invitation id")
	if err != nil {
		return err
	}

	if _, err := requireOrgMember(c.Context(), h.app, orgID, userID, "owner", "admin"); err != nil {
		return err
	}

	invitation, err := h.repo().Get(c.Context(), invitationID)
	if err != nil {
		return err
	}
	if invitation.OrganizationID != orgID {
		return apperr.New(apperr.KindNotFound, "Invitation not found")
	}

	if err := h.repo().Delete(c.Context(), invitationID); err != nil {
		return err
	}

	return dtos.Message(c, fiber.StatusOK, "Invitation deleted")
}
