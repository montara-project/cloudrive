package dtos

import (
	"encoding/json"

	"cloudrive/api/internal/lib/validator"

	"github.com/google/uuid"
)

type CreateStorageAccountRequest struct {
	ConfirmDuplicate  bool            `json:"confirm_duplicate"`
	WorkspaceID       uuid.UUID       `json:"workspace_id"`
	ProviderID        uuid.UUID       `json:"provider_id"`
	ProviderSlug      string          `json:"provider_slug"`
	DisplayName       string          `json:"display_name"`
	AccountEmail      string          `json:"account_email"`
	ExternalAccountID string          `json:"external_account_id"`
	Settings          json.RawMessage `json:"settings"`
	Credentials       json.RawMessage `json:"credentials"`
}

func (dto CreateStorageAccountRequest) Validate(v *validator.MapValidator) {
	v.Field("workspace_id").Required().UUID()
	// provider_id or provider_slug identifies the provider; the handler
	// enforces that at least one is present.
	v.Field("provider_id").UUID()
	v.Field("provider_slug").String()
	v.Field("display_name").Required().String()
	v.Field("account_email").Email()
	v.Field("external_account_id").Required().String()
	v.Field("settings")
	v.Field("credentials").Required()
}

// TestStorageAccountRequest binds unsaved credentials/settings for a
// read-only connection test; nothing is persisted.
type TestStorageAccountRequest struct {
	WorkspaceID  uuid.UUID       `json:"workspace_id"`
	ProviderID   uuid.UUID       `json:"provider_id"`
	ProviderSlug string          `json:"provider_slug"`
	Settings     json.RawMessage `json:"settings"`
	Credentials  json.RawMessage `json:"credentials"`
}

func (dto TestStorageAccountRequest) Validate(v *validator.MapValidator) {
	v.Field("workspace_id").Required().UUID()
	v.Field("provider_id").UUID()
	v.Field("provider_slug").String()
	v.Field("settings")
	v.Field("credentials").Required()
}

type UpdateStorageAccountRequest struct {
	ConfirmDuplicate bool            `json:"confirm_duplicate"`
	DisplayName      string          `json:"display_name"`
	Status           string          `json:"status"`
	Settings         json.RawMessage `json:"settings"`
}

func (dto UpdateStorageAccountRequest) Validate(v *validator.MapValidator) {
	v.Field("display_name").String()
	v.Field("status").WithinS("pending_auth", "active", "expired", "revoked", "error")
	v.Field("settings")
}

type UpdateCredentialsRequest struct {
	UpdateStorageAccountRequest
	Credentials json.RawMessage `json:"credentials"`
}

func (dto UpdateCredentialsRequest) Validate(v *validator.MapValidator) {
	dto.UpdateStorageAccountRequest.Validate(v)
	v.Field("credentials").Required()
}

// AuthorizeStorageOAuthRequest binds the body of the OAuth authorize
// endpoint: the workspace the provider account will be connected to.
type AuthorizeStorageOAuthRequest struct {
	WorkspaceID string `json:"workspace_id"`
}

func (dto AuthorizeStorageOAuthRequest) Validate(v *validator.MapValidator) {
	v.Field("workspace_id").Required().UUID()
}

// ListStorageAccountsQuery binds the query params of the account list
// endpoint.
type ListStorageAccountsQuery struct {
	ListQuery
	Q           string `query:"q"`
	ProviderID  string `query:"provider_id"`
	Status      string `query:"status"`
	WorkspaceID string `query:"workspace_id"`
}

func (dto ListStorageAccountsQuery) Validate(v *validator.MapValidator) {
	dto.ListQuery.Validate(v)
	v.Field("q").Regex(`^[^\x00]{0,100}$`)
	v.Field("provider_id").UUID()
	v.Field("status").WithinS("pending_auth", "active", "expired", "revoked", "error")
	v.Field("order_by").WithinS("id", "display_name", "status", "created_at", "updated_at", "account_email", "provider", "used_bytes", "total_bytes", "free_bytes", "checked_at")
	v.Field("workspace_id").Required().UUID()
}
