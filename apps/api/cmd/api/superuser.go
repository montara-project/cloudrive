package main

import (
	"context"
	"time"

	"cloudrive/api/internal/app"
	appmodels "cloudrive/api/internal/models"

	authulamodels "github.com/Authula/authula/models"
	"github.com/google/uuid"
)

// promoteSuperUser is the SuperUserSeeder callback: it mirrors the Authula user
// directly into the application's users table (independent of Authula's
// after-create hook, which only logs failures) and grants the super_user role.
func promoteSuperUser(application *app.Application) func(*authulamodels.User) error {
	return func(user *authulamodels.User) error {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		id, err := uuid.Parse(user.ID)
		if err != nil {
			return err
		}

		first, last := splitName(user.Name)
		if err := application.Repositories.User.Upsert(ctx, appmodels.User{
			ID:        id,
			Email:     user.Email,
			FirstName: first,
			LastName:  last,
			Image:     user.Image,
			Role:      appmodels.UserRoleSuperUser,
		}); err != nil {
			return err
		}

		// Upsert only sets role on insert; the promote path must overwrite an
		// existing row's role explicitly.
		return application.Repositories.User.SetRole(ctx, id, appmodels.UserRoleSuperUser)
	}
}
