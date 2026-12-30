package dtos

import (
	"cloudrive/api/internal/lib/validator"

	"github.com/google/uuid"
)

type AddWorkspaceMemberRequest struct {
	UserID uuid.UUID `json:"user_id"`
	Role   string    `json:"role"`
}

func (dto AddWorkspaceMemberRequest) Validate(v *validator.MapValidator) {
	v.Field("user_id").Required().UUID()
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
