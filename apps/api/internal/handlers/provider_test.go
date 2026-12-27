package handlers

import (
	"net/url"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
)

func TestProviderSetup(t *testing.T) {
	registry := &connectors.Registry{
		AuthBaseURL:    "https://api.example.org:8443/",
		GoogleClientID: "test", GoogleClientSecret: "test",
		OneDriveClientID: "test",
	}
	for _, slug := range []string{"google_drive", "onedrive", "dropbox", "smb", "s3_compatible"} {
		t.Run(slug, func(t *testing.T) {
			setup := providerWithSetup(models.Provider{Slug: slug}, registry).OAuth
			if slug == "smb" || slug == "s3_compatible" {
				if setup != nil {
					t.Fatal("unexpected OAuth setup")
				}
				return
			}
			if setup == nil || setup.Configured != (slug == "google_drive") {
				t.Fatal("wrong OAuth availability")
			}
			consent, err := url.Parse(registry.Flow(slug).AuthorizationURL("state"))
			if err != nil {
				t.Fatal(err)
			}
			want := "https://api.example.org:8443/v1/storage/oauth/" + slug + "/callback"
			if setup.RedirectURI != want || setup.RedirectURI != consent.Query().Get("redirect_uri") {
				t.Fatal("catalog redirect must match API origin and consent request")
			}
		})
	}
}
