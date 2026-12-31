package repositories

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"

	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/models"

	"github.com/google/uuid"
)

// OrganizationInvitationRepository manages organization_invitations.
type OrganizationInvitationRepository struct {
	BaseRepository
}

func invitationDigest(token string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(token))) }

const organizationInvitationColumns = `
	id, organization_id, email, role, status, invited_by, expires_at, created_at, updated_at,
	CAST(workspace_id AS TEXT), workspace_role`

func scanOrganizationInvitation(row rowScanner) (models.OrganizationInvitation, error) {
	var i models.OrganizationInvitation
	err := row.Scan(&i.ID, &i.OrganizationID, &i.Email, &i.Role, &i.Status,
		&i.InvitedBy, &i.ExpiresAt, &i.CreatedAt, &i.UpdatedAt, &i.WorkspaceID, &i.WorkspaceRole)
	return i, translateNotFound("organization_invitations", err)
}

// organizationInvitationSortColumns whitelists the columns a `sorted` value
// may order by.
var organizationInvitationSortColumns = map[string]string{
	"id":         "id",
	"email":      "email",
	"role":       "role",
	"status":     "status",
	"created_at": "created_at",
	"expires_at": "expires_at",
}

// Create stores the digest. The partial unique index rejects concurrent duplicate invitations.
func (r *OrganizationInvitationRepository) Create(ctx context.Context, i models.OrganizationInvitation) error {
	// Release the partial unique index when re-inviting an expired address.
	if _, err := r.execContext(ctx, `UPDATE organization_invitations SET status='expired',updated_at=CURRENT_TIMESTAMP
 WHERE organization_id=$1 AND lower(email)=lower($2) AND status='pending' AND expires_at<=CURRENT_TIMESTAMP`, i.OrganizationID, i.Email); err != nil {
		return err
	}
	_, err := r.execContext(ctx, `
		INSERT INTO organization_invitations (id, organization_id, email, role, status, token, invited_by, expires_at, workspace_id, workspace_role)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
		i.ID, i.OrganizationID, i.Email, i.Role, i.Status, invitationDigest(i.Token), i.InvitedBy, i.ExpiresAt, i.WorkspaceID, i.WorkspaceRole,
	)
	return translateDuplicate(err, "a pending invitation for this email already exists")
}

// PendingForEmail returns the unexpired pending invitation for an email in
// an organization, if one exists.
func (r *OrganizationInvitationRepository) PendingForEmail(ctx context.Context, organizationID uuid.UUID, email string) (models.OrganizationInvitation, error) {
	query := fmt.Sprintf(`SELECT %s FROM organization_invitations
		WHERE organization_id = $1 AND lower(email) = lower($2) AND status = 'pending' AND expires_at > CURRENT_TIMESTAMP`,
		organizationInvitationColumns)
	return scanOrganizationInvitation(r.queryRowContext(ctx, query, organizationID, email))
}

// Get returns one invitation by id.
func (r *OrganizationInvitationRepository) Get(ctx context.Context, id uuid.UUID) (models.OrganizationInvitation, error) {
	query := fmt.Sprintf(`SELECT %s FROM organization_invitations WHERE id = $1`, organizationInvitationColumns)
	return scanOrganizationInvitation(r.queryRowContext(ctx, query, id))
}

// GetByToken returns one invitation by its link token.
func (r *OrganizationInvitationRepository) GetByToken(ctx context.Context, token string) (models.OrganizationInvitation, error) {
	query := fmt.Sprintf(`SELECT %s FROM organization_invitations WHERE token = $1`, organizationInvitationColumns)
	return scanOrganizationInvitation(r.queryRowContext(ctx, query, invitationDigest(token)))
}

// ListByOrganization returns one page of an organization's invitations,
// ordered by p.Sorted. Callers clamp the offset/limit first (see
// dtos.ListQuery.Clamp).
func (r *OrganizationInvitationRepository) ListByOrganization(ctx context.Context, organizationID uuid.UUID, p ListParams) ([]models.OrganizationInvitation, error) {
	query := fmt.Sprintf(`
		SELECT %s FROM organization_invitations
		WHERE organization_id = $1
		ORDER BY %s, id
		LIMIT $2 OFFSET $3`,
		organizationInvitationColumns,
		resolveOrder(p.Sorted, organizationInvitationSortColumns, "created_at DESC"))

	rows, err := r.queryContext(ctx, query, organizationID, p.Limit, p.Offset)
	if err != nil {
		return nil, err
	}
	return collectRows(rows, scanOrganizationInvitation)
}

// CountByOrganization returns how many invitations the organization has, for
// the response meta block.
func (r *OrganizationInvitationRepository) CountByOrganization(ctx context.Context, organizationID uuid.UUID) (int64, error) {
	var count int64
	query := `SELECT COUNT(*) FROM organization_invitations WHERE organization_id = $1`
	err := r.queryRowContext(ctx, query, organizationID).Scan(&count)
	return count, err
}

// Accept claims the token and adds missing memberships in one transaction.
func (r *OrganizationInvitationRepository) Accept(ctx context.Context, token string, uid uuid.UUID) (models.AcceptedInvitation, error) {
	var member models.AcceptedInvitation
	db, err := r.pool()
	if err != nil {
		return member, err
	}
	member.UserID = uid
	if member.ID, err = uuid.NewV7(); err != nil {
		return member, err
	}
	err = lib.WithTransaction(ctx, db, func(tx *sql.Tx) error {
		var wsID, wsRole sql.NullString
		err := tx.QueryRowContext(ctx, `
 UPDATE organization_invitations SET status='accepted', updated_at=CURRENT_TIMESTAMP
 WHERE token=$1 AND status='pending' AND expires_at>CURRENT_TIMESTAMP
 AND lower(email)=(SELECT lower(email) FROM authula.users WHERE id=$2 AND email_verified)
 AND organization_id IN (SELECT id FROM organizations WHERE deleted_at IS NULL)
 RETURNING organization_id,role,CAST(workspace_id AS TEXT),workspace_role`, invitationDigest(token), uid).Scan(&member.OrganizationID, &member.Role, &wsID, &wsRole)
		if errors.Is(err, sql.ErrNoRows) {
			return apperr.New(apperr.KindForbidden, "This invitation is invalid, expired, already used or intended for a different email address")
		}
		if err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO organization_members (id, organization_id, user_id, role)
			VALUES ($1, $2, $3, $4) ON CONFLICT (organization_id, user_id) DO NOTHING`,
			member.ID, member.OrganizationID, uid, member.Role); err != nil {
			return err
		}
		if wsID.Valid && wsID.String != "" && wsRole.Valid {
			// Soft deletion leaves the organization grant intact.
			wsMemberID, err := uuid.NewV7()
			if err != nil {
				return err
			}
			if _, err := tx.ExecContext(ctx, `
 INSERT INTO workspace_members (id, workspace_id, organization_id, user_id, role)
 SELECT $1, id, organization_id, $4, $5 FROM workspaces
 WHERE id=$2 AND organization_id=$3 AND deleted_at IS NULL
 ON CONFLICT (workspace_id, user_id) DO NOTHING`,
				wsMemberID, wsID.String, member.OrganizationID, uid, wsRole.String); err != nil {
				return err
			}
			err = tx.QueryRowContext(ctx, `
 SELECT w.name, m.role FROM workspaces w
 JOIN workspace_members m ON m.workspace_id = w.id AND m.organization_id = w.organization_id
 WHERE w.id=$1 AND w.organization_id=$2 AND m.user_id=$3 AND w.deleted_at IS NULL`,
				wsID.String, member.OrganizationID, uid).Scan(&member.WorkspaceName, &member.WorkspaceRole)
			if err != nil && !errors.Is(err, sql.ErrNoRows) {
				return err
			}
		}
		members := OrganizationMemberRepository{BaseRepository{cfg: r.cfg, DB: tx}}
		member.OrganizationMember, err = members.Get(ctx, member.OrganizationID, uid)
		return err
	})
	return member, err
}

// UpdateStatus closes pending invitations only.
func (r *OrganizationInvitationRepository) UpdateStatus(ctx context.Context, id uuid.UUID, status string) error {
	res, err := r.execContext(ctx, `
		UPDATE organization_invitations
		SET status = $2, updated_at = now()
		WHERE id = $1 AND status = 'pending'`,
		id, status,
	)
	if err != nil {
		return err
	}
	return requireAffected(res, "organization invitation")
}

// Delete hard-removes the invitation row.
func (r *OrganizationInvitationRepository) Delete(ctx context.Context, id uuid.UUID) error {
	res, err := r.execContext(ctx, `DELETE FROM organization_invitations WHERE id = $1`, id)
	if err != nil {
		return err
	}
	return requireAffected(res, "organization invitation")
}
