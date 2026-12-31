package models

import (
	"time"

	"github.com/google/uuid"
)

// WorkspaceID and WorkspaceRole are paired. Only the creation response includes the secret.
type OrganizationInvitation struct {
	ID             uuid.UUID  `db:"id" json:"id"`
	OrganizationID uuid.UUID  `db:"organization_id" json:"organization_id"`
	Email          string     `db:"email" json:"email"`
	Role           string     `db:"role" json:"role"`
	WorkspaceID    *uuid.UUID `db:"workspace_id" json:"workspace_id,omitempty"`
	WorkspaceRole  *string    `db:"workspace_role" json:"workspace_role,omitempty"`
	Status         string     `db:"status" json:"status"`
	Token          string     `db:"token" json:"token"`
	InvitedBy      uuid.UUID  `db:"invited_by" json:"invited_by"`
	ExpiresAt      time.Time  `db:"expires_at" json:"expires_at"`
	CreatedAt      time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt      time.Time  `db:"updated_at" json:"updated_at"`
}

type AcceptedInvitation struct {
	OrganizationMember
	WorkspaceName string `json:"workspace_name,omitempty"`
	WorkspaceRole string `json:"workspace_role,omitempty"`
}
