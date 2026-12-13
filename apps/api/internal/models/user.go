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

// GeneralPrefs is the per-user general settings document stored in
// users.general_prefs (JSONB): locale reads plus everyday upload behaviour.
// Empty fields mean "use the default" — see DefaultGeneralPrefs.
type GeneralPrefs struct {
	Language          string `json:"language,omitempty"`           // en | id | de
	DateFormat        string `json:"date_format,omitempty"`        // long | numeric | iso
	TimeZone          string `json:"time_zone,omitempty"`          // IANA name
	UploadDestination string `json:"upload_destination,omitempty"` // workspace slug or "" = inbox fallback
	AutoRename        *bool  `json:"auto_rename,omitempty"`
	ResumeUploads     *bool  `json:"resume_uploads,omitempty"`
	ConfirmDelete     *bool  `json:"confirm_delete,omitempty"`
}

// DefaultGeneralPrefs mirrors the Settings — General redesign defaults.
func DefaultGeneralPrefs() GeneralPrefs {
	on := true
	return GeneralPrefs{
		Language: "en", DateFormat: "long", TimeZone: "Asia/Jakarta",
		AutoRename: &on, ResumeUploads: &on, ConfirmDelete: &on,
	}
}

// WithDefaults fills unset fields from the defaults.
func (p GeneralPrefs) WithDefaults() GeneralPrefs {
	d := DefaultGeneralPrefs()
	if p.Language == "" {
		p.Language = d.Language
	}
	if p.DateFormat == "" {
		p.DateFormat = d.DateFormat
	}
	if p.TimeZone == "" {
		p.TimeZone = d.TimeZone
	}
	if p.AutoRename == nil {
		p.AutoRename = d.AutoRename
	}
	if p.ResumeUploads == nil {
		p.ResumeUploads = d.ResumeUploads
	}
	if p.ConfirmDelete == nil {
		p.ConfirmDelete = d.ConfirmDelete
	}
	return p
}

// SharingPrefs is the per-user sharing defaults document stored in
// users.sharing_prefs (JSONB): the default public-link ticket (who can open,
// downloads, password, file names, validity) plus the share-path rules.
// Nil/empty fields mean "use the default" — see DefaultSharingPrefs.
type SharingPrefs struct {
	AnyoneWithLink  *bool `json:"anyone_with_link,omitempty"`
	AllowDownloads  *bool `json:"allow_downloads,omitempty"`
	RequirePassword *bool `json:"require_password,omitempty"`
	ShowFileNames   *bool `json:"show_file_names,omitempty"`
	ValidDays       *int  `json:"valid_days,omitempty"` // nil = default; 0 = never expires
	MembersOnly     *bool `json:"members_only,omitempty"`
	EditorsReshare  *bool `json:"editors_reshare,omitempty"`
	NotifyShares    *bool `json:"notify_shares,omitempty"`
}

// DefaultSharingPrefs mirrors the Settings — Sharing & Links redesign
// defaults: anyone with the link, downloads allowed, no password, file
// names shown, 30-day validity; outside emails allowed, re-share off,
// email on each share.
func DefaultSharingPrefs() SharingPrefs {
	on, off, days := true, false, 30
	return SharingPrefs{
		AnyoneWithLink: &on, AllowDownloads: &on, RequirePassword: &off,
		ShowFileNames: &on, ValidDays: &days,
		MembersOnly: &off, EditorsReshare: &off, NotifyShares: &on,
	}
}

// WithDefaults fills unset fields from the defaults.
func (p SharingPrefs) WithDefaults() SharingPrefs {
	d := DefaultSharingPrefs()
	if p.AnyoneWithLink == nil {
		p.AnyoneWithLink = d.AnyoneWithLink
	}
	if p.AllowDownloads == nil {
		p.AllowDownloads = d.AllowDownloads
	}
	if p.RequirePassword == nil {
		p.RequirePassword = d.RequirePassword
	}
	if p.ShowFileNames == nil {
		p.ShowFileNames = d.ShowFileNames
	}
	if p.ValidDays == nil {
		p.ValidDays = d.ValidDays
	}
	if p.MembersOnly == nil {
		p.MembersOnly = d.MembersOnly
	}
	if p.EditorsReshare == nil {
		p.EditorsReshare = d.EditorsReshare
	}
	if p.NotifyShares == nil {
		p.NotifyShares = d.NotifyShares
	}
	return p
}

// PrivacyPrefs is the per-user privacy visibility document stored in
// users.privacy_prefs (JSONB): who can see the profile, find the user in
// search, see activity status, and whether the name appears on public
// links. Nil fields mean "use the default" — see DefaultPrivacyPrefs.
type PrivacyPrefs struct {
	ShowProfile    *bool `json:"show_profile,omitempty"`
	AppearInSearch *bool `json:"appear_in_search,omitempty"`
	ShareActivity  *bool `json:"share_activity,omitempty"`
	NameOnLinks    *bool `json:"name_on_links,omitempty"`
}

// DefaultPrivacyPrefs mirrors the Settings — Privacy redesign defaults:
// profile shown, findable in search, activity hidden, name on links shown.
func DefaultPrivacyPrefs() PrivacyPrefs {
	on, off := true, false
	return PrivacyPrefs{
		ShowProfile: &on, AppearInSearch: &on,
		ShareActivity: &off, NameOnLinks: &on,
	}
}

// WithDefaults fills unset fields from the defaults.
func (p PrivacyPrefs) WithDefaults() PrivacyPrefs {
	d := DefaultPrivacyPrefs()
	if p.ShowProfile == nil {
		p.ShowProfile = d.ShowProfile
	}
	if p.AppearInSearch == nil {
		p.AppearInSearch = d.AppearInSearch
	}
	if p.ShareActivity == nil {
		p.ShareActivity = d.ShareActivity
	}
	if p.NameOnLinks == nil {
		p.NameOnLinks = d.NameOnLinks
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
	ID                uuid.UUID       `db:"id" json:"id"`
	Email             string          `db:"email" json:"email"`
	FirstName         string          `db:"first_name" json:"first_name"`
	LastName          *string         `db:"last_name" json:"last_name,omitempty"`
	Image             *string         `db:"image" json:"image,omitempty"`
	JobTitle          *string         `db:"job_title" json:"job_title,omitempty"`
	Bio               *string         `db:"bio" json:"bio,omitempty"`
	Phone             *string         `db:"phone" json:"phone,omitempty"`
	NotificationPrefs json.RawMessage `db:"notification_prefs" json:"notification_prefs,omitempty"`
	GeneralPrefs      json.RawMessage `db:"general_prefs" json:"general_prefs,omitempty"`
	SharingPrefs      json.RawMessage `db:"sharing_prefs" json:"sharing_prefs,omitempty"`
	PrivacyPrefs      json.RawMessage `db:"privacy_prefs" json:"privacy_prefs,omitempty"`
	Role              string          `db:"role" json:"role"`
	CreatedAt         time.Time       `db:"created_at" json:"created_at"`
	UpdatedAt         time.Time       `db:"updated_at" json:"updated_at"`
}
