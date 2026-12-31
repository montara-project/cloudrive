package handlers

import (
	"cloudrive/api/internal/app"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/repositories"

	"github.com/gofiber/fiber/v3"
)

type userHandler struct {
	app *app.Application
}

func (h *userHandler) repo() *repositories.UserRepository {
	return &h.app.Repositories.User
}

// Me returns the authenticated user's application profile. The bearer token
// is validated by the Authorization middleware, which also sets the uid local
// this handler reads.
func (h *userHandler) Me(c fiber.Ctx) error {
	uid, err := lib.ContextGetUID(c)
	if err != nil {
		return errUnauthorized
	}

	user, err := h.repo().Get(c.Context(), uid)
	if err != nil {
		return err
	}

	return dtos.OK(c, user)
}

// UpdateMe overwrites the authenticated user's editable profile fields and
// returns the refreshed profile. Only the uid from the bearer token is used,
// so a caller can never edit another user's profile.
func (h *userHandler) UpdateMe(c fiber.Ctx) error {
	uid, err := lib.ContextGetUID(c)
	if err != nil {
		return errUnauthorized
	}

	req := &dtos.UpdateProfileRequest{}
	if err := lib.ValidateRequestBody(c, req); err != nil {
		return err
	}

	user, err := h.repo().UpdateProfile(c.Context(), uid, req.FirstName, req.LastName, req.JobTitle, req.Bio, req.Phone)
	if err != nil {
		return err
	}
	if req.NotificationPrefs != nil {
		user, err = h.repo().UpdateNotificationPrefs(c.Context(), uid, *req.NotificationPrefs)
		if err != nil {
			return err
		}
	}
	if req.GeneralPrefs != nil {
		user, err = h.repo().UpdateGeneralPrefs(c.Context(), uid, *req.GeneralPrefs)
		if err != nil {
			return err
		}
	}
	if req.SharingPrefs != nil {
		user, err = h.repo().UpdateSharingPrefs(c.Context(), uid, *req.SharingPrefs)
		if err != nil {
			return err
		}
	}
	if req.PrivacyPrefs != nil {
		user, err = h.repo().UpdatePrivacyPrefs(c.Context(), uid, *req.PrivacyPrefs)
		if err != nil {
			return err
		}
	}

	return dtos.OK(c, user)
}
