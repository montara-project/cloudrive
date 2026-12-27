package handlers

import (
	"cloudrive/api/internal/models"
	"github.com/google/uuid"
	"testing"
)

func TestGoogleAvailable(t *testing.T) {
	ws := uuid.New()
	a := models.StorageAccount{WorkspaceID: ws, Status: "active"}
	p := models.Provider{Slug: "google_drive", IsActive: true}
	if !googleAvailable(ws, a, p) || googleAvailable(uuid.New(), a, p) {
		t.Fatal("workspace scope")
	}
	a.Status = "revoked"
	if googleAvailable(ws, a, p) {
		t.Fatal("disconnected account")
	}
}
