package dtos

import (
	"encoding/json"

	"cloudrive/api/internal/lib/validator"
)

// UpdateProfileRequest is the editable slice of PATCH /v1/me. Email and role
// are deliberately absent: email is Authula-owned (the sign-in identity) and
// role is server-assigned. Empty strings clear the optional fields.
type UpdateProfileRequest struct {
	FirstName         string           `json:"first_name"`
	LastName          string           `json:"last_name"`
	JobTitle          string           `json:"job_title"`
	Bio               string           `json:"bio"`
	Phone             string           `json:"phone"`
	NotificationPrefs *json.RawMessage `json:"notification_prefs,omitempty"`
	GeneralPrefs      *json.RawMessage `json:"general_prefs,omitempty"`
	SharingPrefs      *json.RawMessage `json:"sharing_prefs,omitempty"`
	PrivacyPrefs      *json.RawMessage `json:"privacy_prefs,omitempty"`
}

func (dto UpdateProfileRequest) Validate(v *validator.MapValidator) {
	v.Field("first_name").Required().String()
	v.Field("last_name").String()
	v.Field("job_title").String()
	v.Field("bio").String()
	v.Field("phone").String()
	v.Field("notification_prefs")
	v.Field("general_prefs")
	v.Field("sharing_prefs")
	v.Field("privacy_prefs")
}
