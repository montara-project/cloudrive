package models

import (
	"encoding/json"
	"time"

	"github.com/google/uuid"
)

// NotificationPrefs is the per-user email notification document stored in
// users.notification_prefs (JSONB). Nil fields mean "use the default" — see
// DefaultNotificationPrefs. Kept on the user row (not a separate table)
// because it is only ever read/written with the profile.
type NotificationPrefs struct {
	FileShared   *bool  `json:"file_shared,omitempty"`
	LinkOpened   *bool  `json:"link_opened,omitempty"`
	StorageAlert *bool  `json:"storage_alert,omitempty"`
	WeeklyDigest *bool  `json:"weekly_digest,omitempty"`
	ProductNews  *bool  `json:"product_news,omitempty"`
	Digest       string `json:"digest,omitempty"` // immediately | daily | weekly
}

// DefaultNotificationPrefs mirrors the Settings — Notifications redesign
// defaults: shares, link opens and storage alerts on; weekly summary and
// product news off; weekly digest.
func DefaultNotificationPrefs() NotificationPrefs {
	on, off := true, false
	return NotificationPrefs{
		FileShared: &on, LinkOpened: &on, StorageAlert: &on,
		WeeklyDigest: &off, ProductNews: &off, Digest: "weekly",
	}
}

// WithDefaults returns the prefs with every unset field filled from the
// defaults, so API consumers always see a complete document.
func (p NotificationPrefs) WithDefaults() NotificationPrefs {
	d := DefaultNotificationPrefs()
	if p.FileShared == nil {
		p.FileShared = d.FileShared
	}
	if p.LinkOpened == nil {
		p.LinkOpened = d.LinkOpened
	}
	if p.StorageAlert == nil {
		p.StorageAlert = d.StorageAlert
	}
	if p.WeeklyDigest == nil {
		p.WeeklyDigest = d.WeeklyDigest
	}
	if p.ProductNews == nil {
		p.ProductNews = d.ProductNews
	}
	if p.Digest == "" {
		p.Digest = d.Digest
	}
	return p
}
// Application-wide roles stored in users.role (enforced by a CHECK constraint
// in migration 000001).
const (
	UserRoleSuperUser = "super_user"
	UserRoleUser      = "user"
)

// User is the application-side mirror of Authula's user record. The ID is
// Authula's user ID, so ownership references across the app can point at the
// same identity Authula authenticates.
type User struct {
	ID        uuid.UUID `db:"id" json:"id"`
	Email     string    `db:"email" json:"email"`
	FirstName string    `db:"first_name" json:"first_name"`
	LastName  *string   `db:"last_name" json:"last_name,omitempty"`
	Image     *string   `db:"image" json:"image,omitempty"`
	JobTitle  *string   `db:"job_title" json:"job_title,omitempty"`
	Bio       *string   `db:"bio" json:"bio,omitempty"`
	Phone     *string   `db:"phone" json:"phone,omitempty"`
	NotificationPrefs json.RawMessage `db:"notification_prefs" json:"notification_prefs,omitempty"`
	Role      string    `db:"role" json:"role"`
	CreatedAt time.Time `db:"created_at" json:"created_at"`
	UpdatedAt time.Time `db:"updated_at" json:"updated_at"`
}
