package dtos

import (
	"regexp"

	"cloudrive/api/internal/lib/validator"

	"github.com/google/uuid"
)

// codeChallengePattern is a base64url SHA-256 digest (PKCE method S256).
var codeChallengePattern = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)

type ConnectAuthorizeRequest struct {
	ClientID         string    `json:"client_id"`
	RedirectURI      string    `json:"redirect_uri"`
	CodeChallenge    string    `json:"code_challenge"`
	WorkspaceID      uuid.UUID `json:"workspace_id"`
	StorageAccountID uuid.UUID `json:"storage_account_id"`
}

func (dto ConnectAuthorizeRequest) Validate(v *validator.MapValidator) {
	v.Field("client_id").Required().String()
	v.Field("redirect_uri").Required().String()
	v.Field("code_challenge").Required().Match(codeChallengePattern)
	v.Field("workspace_id").Required().UUID()
	v.Field("storage_account_id").Required().UUID()
}

type ConnectTokenRequest struct {
	ClientID     string `json:"client_id"`
	RedirectURI  string `json:"redirect_uri"`
	Code         string `json:"code"`
	CodeVerifier string `json:"code_verifier"`
}

func (dto ConnectTokenRequest) Validate(v *validator.MapValidator) {
	v.Field("client_id").Required().String()
	v.Field("redirect_uri").Required().String()
	v.Field("code").Required().String()
	v.Field("code_verifier").Required().String()
}

// ConnectTokenResponse is everything an S3 client needs. The secret is shown
// only here.
type ConnectTokenResponse struct {
	Endpoint        string `json:"endpoint"`
	Region          string `json:"region"`
	Bucket          string `json:"bucket"`
	AccessKeyID     string `json:"access_key_id"`
	SecretAccessKey string `json:"secret_access_key"`
}
