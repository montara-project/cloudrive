package seeders

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/mail"

	"cloudrive/api/internal/models"

	authulamodels "github.com/Authula/authula/models"
	authulaservices "github.com/Authula/authula/services"
)

// Password bounds for the super user; both bounds match the email-password
// plugin in cmd/api/authula.go, which would otherwise refuse sign-in.
const (
	MinPasswordLen = 8
	MaxPasswordLen = 128
)

// ValidateSuperUser checks SUPER_USER credentials before seeding — the account
// they create can sign in straight away.
func ValidateSuperUser(email, password string) error {
	if addr, err := mail.ParseAddress(email); err != nil || addr.Address != email {
		return errors.New("must be email:password with a valid email")
	}
	if len(password) < MinPasswordLen || len(password) > MaxPasswordLen {
		return fmt.Errorf("password must be %d to %d characters", MinPasswordLen, MaxPasswordLen)
	}
	return nil
}

// SuperUserSeeder creates the super user through Authula (verified email,
// hashed password in the authula schema), then promotes it: Promote mirrors
// the user into the public users table with the super_user role.
type SuperUserSeeder struct {
	DB       *sql.DB
	Auth     *authulaservices.CoreServices
	Promote  func(*authulamodels.User) error
	Email    string
	Password string
}

func (s SuperUserSeeder) Name() string {
	return "super user"
}

// Seed creates whatever is missing: the user, its email-password account, and
// the mirror row. SUPER_USER is the password's source of truth: a differing
// existing password is reset and sessions ended, so changing SUPER_USER locks
// out a leaked password on the next boot.
func (s SuperUserSeeder) Seed() error {
	// The transaction only holds runSeed's advisory lock; Authula writes on its
	// own connection, so each step is individually repeatable.
	return runSeed(s.DB, func(ctx context.Context, _ *sql.Tx) error {
		user, err := s.Auth.UserService.GetByEmail(ctx, s.Email)
		if err != nil {
			return err
		}
		if user == nil {
			user, err = s.Auth.UserService.Create(ctx, "Super User", s.Email, true, nil, map[string]any{"role": models.UserRoleSuperUser})
			if err != nil {
				return err
			}
		}

		// Set when someone else may hold a session: the password was not
		// SUPER_USER's, or the account was registered unverified, possibly by
		// whoever guessed the email before the first seed.
		revoke := false
		changed := false

		// Password sign-in refuses unverified users; SUPER_USER vouches for this one.
		if !user.EmailVerified {
			user.EmailVerified = true
			changed = true
			revoke = true
		}

		if role, ok := user.Metadata["role"].(string); !ok || role != models.UserRoleSuperUser {
			if user.Metadata == nil {
				user.Metadata = map[string]any{}
			}
			user.Metadata["role"] = models.UserRoleSuperUser
			changed = true
		}

		if changed {
			if user, err = s.Auth.UserService.Update(ctx, user); err != nil {
				return err
			}
		}

		provider := authulamodels.AuthProviderEmail.String()
		account, err := s.Auth.AccountService.GetByUserIDAndProvider(ctx, user.ID, provider)
		if err != nil {
			return err
		}
		if account == nil || account.Password == nil || !s.Auth.PasswordService.Verify(s.Password, *account.Password) {
			revoke = true
			hash, err := s.Auth.PasswordService.Hash(s.Password)
			if err != nil {
				return err
			}
			if account == nil {
				_, err = s.Auth.AccountService.Create(ctx, user.ID, user.Email, provider, &hash)
			} else {
				account.Password = &hash
				_, err = s.Auth.AccountService.Update(ctx, account)
			}
			if err != nil {
				return err
			}
		}

		// Ahead of promotion: no pre-seed session may hold the role.
		if revoke {
			if err := s.Auth.SessionService.DeleteAllByUserID(ctx, user.ID); err != nil {
				return err
			}
		}

		return s.Promote(user)
	})
}
