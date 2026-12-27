package handlers

import (
	"testing"

	"cloudrive/api/internal/models"
)

func TestAccess703Roles(t *testing.T) {
	for _, op := range []string{"item", "change"} {
		roles := access703Roles(op)
		for _, role := range []string{"owner", "admin", "member", "viewer", ""} {
			if len(roles) == 0 || memberHasRole(models.OrganizationMember{Role: role}, roles) != (role == "admin" || role == "owner") {
				t.Fatalf("incorrect %s authorization for %q", op, role)
			}
		}
	}
}
