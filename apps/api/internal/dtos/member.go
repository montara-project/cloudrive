package dtos

import (
	"cloudrive/api/internal/lib/validator"

	"github.com/google/uuid"
)

type AddWorkspaceMemberRequest struct {
	UserID *uuid.UUID `json:"user_id"`
	Email  string     `json:"email"`
	Role   string     `json:"role"`
}

func (dto AddWorkspaceMemberRequest) Validate(v *validator.MapValidator) {
	// Either user_id (existing member) or email (looked up server-side) is
	// required; the handler rejects requests carrying neither or both.
	v.Field("user_id").UUID()
	v.Field("email").String()
	v.Field("role").String()
}

// UpdateMemberRoleRequest is shared by organization and workspace member
// role updates.
type UpdateMemberRoleRequest struct {
	Role string `json:"role"`
}

func (dto UpdateMemberRoleRequest) Validate(v *validator.MapValidator) {
	v.Field("role").Required().String()
}
