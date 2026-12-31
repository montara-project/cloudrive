package handlers

import (
	"slices"
	"strings"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/validator"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type workspaceMemberHandler struct {
	app *app.Application
}

func (h *workspaceMemberHandler) repo() *repositories.WorkspaceMemberRepository {
	return &h.app.Repositories.WorkspaceMember
}

// authorize loads the workspace and authorizes the user: any organization
// member may read; when manage is true the user must hold the organization
// owner/admin role or be a workspace admin.
func (h *workspaceMemberHandler) authorize(c fiber.Ctx, wsID, userID uuid.UUID, manage bool) (models.Workspace, error) {
	workspace, err := h.app.Repositories.Workspace.Get(c.Context(), wsID)
	if err != nil {
		return models.Workspace{}, err
	}

	member, err := h.app.Repositories.OrganizationMember.Get(c.Context(), workspace.OrganizationID, userID)
	if err != nil {
		return models.Workspace{}, apperr.New(apperr.KindForbidden, "You do not have access to this workspace")
	}

	if !manage {
		return workspace, nil
	}

	if member.Role == "owner" || member.Role == "admin" {
		return workspace, nil
	}

	if wsMember, err := h.repo().Get(c.Context(), wsID, userID); err == nil && wsMember.Role == "admin" {
		return workspace, nil
	}

	return models.Workspace{}, apperr.New(apperr.KindForbidden, "This action requires owner or admin role")
}

// List returns a workspace's members. Any organization member may read them.
func (h *workspaceMemberHandler) List(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	wsID, err := pathID(c, "wsId", "Invalid workspace id")
	if err != nil {
		return err
	}

	if _, err := h.authorize(c, wsID, userID, false); err != nil {
		return err
	}

	var q dtos.ListQuery
	if err := lib.ValidateRequestQuery(c, &q); err != nil {
		return err
	}
	q.Clamp()

	params := listParams(q)

	members, err := h.repo().ListByWorkspace(c.Context(), wsID, params)
	if err != nil {
		return err
	}
	total, err := h.repo().CountByWorkspace(c.Context(), wsID)
	if err != nil {
		return err
	}

	return dtos.List(c, members, dtos.ListMeta(int(total), q.Offset, q.Limit))
}

// Add attaches an organization member or invites an outsider by email.
func (h *workspaceMemberHandler) Add(c fiber.Ctx) error {
	c.Set("Cache-Control", "no-store")
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	wsID, err := pathID(c, "wsId", "Invalid workspace id")
	if err != nil {
		return err
	}

	workspace, err := h.authorize(c, wsID, userID, true)
	if err != nil {
		return err
	}

	req := &dtos.AddWorkspaceMemberRequest{}
	if err := lib.ValidateRequestBody(c, req); err != nil {
		return err
	}
	if req.Role == "" {
		req.Role = "member"
	}
	if !slices.Contains([]string{"admin", "member", "viewer"}, req.Role) {
		return apperr.New(apperr.KindBadRequest, "Role must be admin, member, or viewer")
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	if (email == "") == (req.UserID == nil) {
		return apperr.New(apperr.KindBadRequest, "Provide either email or user_id")
	}

	if email != "" {
		if !validator.IsMemberEmail(email) {
			return &lib.ErrValidationFailed{MessageRecord: validator.MessageRecord{"email": {"email must be a valid email address"}}}
		}
		return h.addByEmail(c, workspace, userID, email, req.Role)
	}

	if *req.UserID == uuid.Nil {
		return apperr.New(apperr.KindBadRequest, "Invalid user_id")
	}
	member, err := h.insertMember(c, wsID, workspace.OrganizationID, *req.UserID, req.Role)
	if err != nil {
		return err
	}
	return dtos.Created(c, member, "Member added")
}

func (h *workspaceMemberHandler) insertMember(c fiber.Ctx, wsID, orgID, target uuid.UUID, role string) (models.WorkspaceMember, error) {
	member := models.WorkspaceMember{
		WorkspaceID:    wsID,
		OrganizationID: orgID,
		UserID:         target,
		Role:           role,
	}
	var err error
	if member.ID, err = uuid.NewV7(); err != nil {
		return member, err
	}
	if err := h.repo().Add(c.Context(), member); err != nil {
		return member, err
	}
	return h.repo().Get(c.Context(), wsID, target)
}

var errInvitationPending = apperr.New(apperr.KindConflict, "An invitation for this email is already pending. To replace it, revoke it in the organization's Invitations tab first.")

func (h *workspaceMemberHandler) addByEmail(c fiber.Ctx, workspace models.Workspace, caller uuid.UUID, email, role string) error {
	ctx := c.Context()
	orgID := workspace.OrganizationID

	targetID, err := h.app.Repositories.OrganizationMember.UserIDByEmail(ctx, orgID, email)
	if err != nil && !isNotFound(err) {
		return err
	}
	if err == nil {
		if _, err := h.repo().Get(ctx, workspace.ID, targetID); err == nil {
			if targetID == caller {
				return apperr.New(apperr.KindConflict, "You are already a member of this workspace")
			}
			return apperr.New(apperr.KindConflict, "This user is already a member of the workspace")
		} else if !isNotFound(err) {
			return err
		}
		member, err := h.insertMember(c, workspace.ID, orgID, targetID, role)
		if err != nil {
			return err
		}
		return dtos.Created(c, member, "Member added")
	}

	// Outsider path: one pending invitation per organization and email.
	callerMember, err := h.app.Repositories.OrganizationMember.Get(ctx, orgID, caller)
	if err != nil {
		return err
	}
	if callerMember.Role != "owner" && callerMember.Role != "admin" {
		return apperr.New(apperr.KindForbidden, "Inviting someone outside the organization requires an organization owner or admin. Ask one to send this invitation.")
	}
	invitations := &h.app.Repositories.OrganizationInvitation
	if _, err := invitations.PendingForEmail(ctx, orgID, email); err == nil {
		return errInvitationPending
	} else if !isNotFound(err) {
		return err
	}

	return createInvitation(c, h.app, models.OrganizationInvitation{
		OrganizationID: orgID, Email: email, Role: "member", InvitedBy: caller,
		WorkspaceID: &workspace.ID, WorkspaceRole: &role,
	}, "the organization as a member and the "+workspace.Name+" workspace as "+role)
}

// UpdateRole changes a workspace member's role.
func (h *workspaceMemberHandler) UpdateRole(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	wsID, err := pathID(c, "wsId", "Invalid workspace id")
	if err != nil {
		return err
	}

	if _, err := h.authorize(c, wsID, userID, true); err != nil {
		return err
	}

	targetID, err := pathID(c, "userId", "Invalid user id")
	if err != nil {
		return err
	}

	req := &dtos.UpdateMemberRoleRequest{}
	if err := lib.ValidateRequestBody(c, req); err != nil {
		return err
	}
	if !slices.Contains([]string{"admin", "member", "viewer"}, req.Role) {
		return apperr.New(apperr.KindBadRequest, "Role must be admin, member, or viewer")
	}

	if err := h.repo().UpdateRole(c.Context(), wsID, targetID, req.Role); err != nil {
		return err
	}

	member, err := h.repo().Get(c.Context(), wsID, targetID)
	if err != nil {
		return err
	}

	return dtos.OK(c, member)
}

// Remove detaches a user from the workspace. Members removed from the
// organization disappear automatically (database cascade).
func (h *workspaceMemberHandler) Remove(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	wsID, err := pathID(c, "wsId", "Invalid workspace id")
	if err != nil {
		return err
	}

	if _, err := h.authorize(c, wsID, userID, true); err != nil {
		return err
	}

	targetID, err := pathID(c, "userId", "Invalid user id")
	if err != nil {
		return err
	}

	if err := h.repo().Delete(c.Context(), wsID, targetID); err != nil {
		return err
	}

	return dtos.Message(c, fiber.StatusOK, "Member removed")
}
