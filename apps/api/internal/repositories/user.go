package repositories

import (
	"context"
	"encoding/json"
	"fmt"

	"cloudrive/api/internal/models"

	"github.com/google/uuid"
)

// UserRepository manages the public mirror of Authula's users. Authula owns
// the source rows; this table follows them and adds the application role.
type UserRepository struct {
	BaseRepository
}

// The prefs columns are NULL until first saved, and database/sql cannot scan
// NULL into json.RawMessage; '{}' resolves to the defaults in scanUser.
const userColumns = `
	id, email, first_name, last_name, image, job_title, bio, phone,
	COALESCE(notification_prefs, '{}'::jsonb) AS notification_prefs,
	COALESCE(general_prefs, '{}'::jsonb) AS general_prefs,
	COALESCE(sharing_prefs, '{}'::jsonb) AS sharing_prefs,
	COALESCE(privacy_prefs, '{}'::jsonb) AS privacy_prefs,
	role, created_at, updated_at`

func scanUser(row rowScanner) (models.User, error) {
	var u models.User
	err := row.Scan(&u.ID, &u.Email, &u.FirstName, &u.LastName, &u.Image, &u.JobTitle, &u.Bio, &u.Phone, &u.NotificationPrefs, &u.GeneralPrefs, &u.SharingPrefs, &u.PrivacyPrefs, &u.Role, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		return u, translateNotFound("users", err)
	}
	u.NotificationPrefs = resolveNotificationPrefs(u.NotificationPrefs)
	u.GeneralPrefs = resolveGeneralPrefs(u.GeneralPrefs)
	u.SharingPrefs = resolveSharingPrefs(u.SharingPrefs)
	u.PrivacyPrefs = resolvePrivacyPrefs(u.PrivacyPrefs)
	return u, nil
}

// resolveNotificationPrefs fills unset fields from the defaults so consumers
// always receive a complete prefs document (NULL/absent = all defaults).
func resolveNotificationPrefs(raw json.RawMessage) json.RawMessage {
	var p models.NotificationPrefs
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &p)
	}
	merged, err := json.Marshal(p.WithDefaults())
	if err != nil {
		return raw
	}
	return merged
}

func resolveGeneralPrefs(raw json.RawMessage) json.RawMessage {
	var p models.GeneralPrefs
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &p)
	}
	merged, err := json.Marshal(p.WithDefaults())
	if err != nil {
		return raw
	}
	return merged
}

func resolveSharingPrefs(raw json.RawMessage) json.RawMessage {
	var p models.SharingPrefs
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &p)
	}
	merged, err := json.Marshal(p.WithDefaults())
	if err != nil {
		return raw
	}
	return merged
}

func resolvePrivacyPrefs(raw json.RawMessage) json.RawMessage {
	var p models.PrivacyPrefs
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &p)
	}
	merged, err := json.Marshal(p.WithDefaults())
	if err != nil {
		return raw
	}
	return merged
}

// Upsert inserts the user or, when a row with the same id already exists,
// refreshes it from the given Authula state. Called from Authula's user
// service hooks, so it is idempotent and self-heals rows that predate the
// hook being registered. The role column is deliberately insert-only: it is
// set by the super-user seeder (SetRole), never derived from client input.
func (r *UserRepository) Upsert(ctx context.Context, u models.User) error {
	_, err := r.execContext(ctx, `
		INSERT INTO users (id, email, first_name, last_name, image, role)
		VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (id) DO UPDATE
		SET email = EXCLUDED.email,
			first_name = EXCLUDED.first_name,
			last_name = EXCLUDED.last_name,
			image = EXCLUDED.image,
			updated_at = now()`,
		u.ID, u.Email, u.FirstName, u.LastName, u.Image, u.Role,
	)
	return err
}

// SetRole overwrites a user's application role. Only the super-user seeder
// should call it — sign-in syncs never touch the role, so a client-supplied
// sign-up metadata value can never mint itself a privileged role.
func (r *UserRepository) SetRole(ctx context.Context, id uuid.UUID, role string) error {
	_, err := r.execContext(ctx,
		`UPDATE users SET role = $2, updated_at = now() WHERE id = $1`,
		id, role,
	)
	return err
}

// UpdateProfile overwrites the editable profile fields (PATCH /v1/me) and
// returns the refreshed row. Authula sync (Upsert) never touches these
// columns beyond first/last name, so a sign-in can't clobber job_title/bio/phone.
func (r *UserRepository) UpdateProfile(ctx context.Context, id uuid.UUID, firstName, lastName, jobTitle, bio, phone string) (models.User, error) {
	emptyAsNull := func(s string) *string {
		if s == "" {
			return nil
		}
		return &s
	}
	_, err := r.execContext(ctx, `
		UPDATE users SET first_name = $2, last_name = $3, job_title = $4, bio = $5, phone = $6, updated_at = now() WHERE id = $1`,
		id, firstName, emptyAsNull(lastName), emptyAsNull(jobTitle), emptyAsNull(bio), emptyAsNull(phone),
	)
	if err != nil {
		return models.User{}, err
	}
	return r.Get(ctx, id)
}

// UpdateNotificationPrefs overwrites the prefs document (PATCH /v1/me) and
// returns the refreshed row (defaults resolved by scanUser).
func (r *UserRepository) UpdateNotificationPrefs(ctx context.Context, id uuid.UUID, prefs json.RawMessage) (models.User, error) {
	_, err := r.execContext(ctx, `
		UPDATE users SET notification_prefs = $2, updated_at = now() WHERE id = $1`,
		id, prefs,
	)
	if err != nil {
		return models.User{}, err
	}
	return r.Get(ctx, id)
}

// UpdateGeneralPrefs overwrites the general prefs document (PATCH /v1/me).
func (r *UserRepository) UpdateGeneralPrefs(ctx context.Context, id uuid.UUID, prefs json.RawMessage) (models.User, error) {
	_, err := r.execContext(ctx, `
		UPDATE users SET general_prefs = $2, updated_at = now() WHERE id = $1`,
		id, prefs,
	)
	if err != nil {
		return models.User{}, err
	}
	return r.Get(ctx, id)
}

// UpdateSharingPrefs overwrites the sharing prefs document (PATCH /v1/me).
func (r *UserRepository) UpdateSharingPrefs(ctx context.Context, id uuid.UUID, prefs json.RawMessage) (models.User, error) {
	_, err := r.execContext(ctx, `
		UPDATE users SET sharing_prefs = $2, updated_at = now() WHERE id = $1`,
		id, prefs,
	)
	if err != nil {
		return models.User{}, err
	}
	return r.Get(ctx, id)
}

// UpdatePrivacyPrefs overwrites the privacy prefs document (PATCH /v1/me).
func (r *UserRepository) UpdatePrivacyPrefs(ctx context.Context, id uuid.UUID, prefs json.RawMessage) (models.User, error) {
	_, err := r.execContext(ctx, `
		UPDATE users SET privacy_prefs = $2, updated_at = now() WHERE id = $1`,
		id, prefs,
	)
	if err != nil {
		return models.User{}, err
	}
	return r.Get(ctx, id)
}

// Get returns one user by id.
func (r *UserRepository) Get(ctx context.Context, id uuid.UUID) (models.User, error) {
	query := fmt.Sprintf(`SELECT %s FROM users WHERE id = $1`, userColumns)
	return scanUser(r.queryRowContext(ctx, query, id))
}

// GetByEmail returns one user by email address.
func (r *UserRepository) GetByEmail(ctx context.Context, email string) (models.User, error) {
	query := fmt.Sprintf(`SELECT %s FROM users WHERE email = $1`, userColumns)
	return scanUser(r.queryRowContext(ctx, query, email))
}

// Delete removes a mirrored user row by id (used by the OIDC gate when a
// newly created sign-in is refused before issuing a session).
func (r *UserRepository) Delete(ctx context.Context, id uuid.UUID) error {
	_, err := r.execContext(ctx, `DELETE FROM users WHERE id = $1`, id)
	return err
}

// IsSuperUser checks the server-managed role without loading profile fields.
func (r *UserRepository) IsSuperUser(ctx context.Context, id uuid.UUID) (bool, error) {
	var allowed bool
	err := r.queryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE id = $1 AND role = $2)`, id, models.UserRoleSuperUser).Scan(&allowed)
	return allowed, err
}
