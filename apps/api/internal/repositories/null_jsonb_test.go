package repositories

import (
	"database/sql"
	"encoding/json"
	"testing"

	"cloudrive/api/internal/config"
	"cloudrive/api/internal/models"
)

// TestNullJSONBColumns reads rows whose nullable jsonb columns were never
// written. database/sql cannot scan NULL into json.RawMessage, so the column
// lists must coalesce; users then resolve to the default prefs.
func TestNullJSONBColumns(t *testing.T) {
	db, err := sql.Open("pgx", reposDatabase(t))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer db.Close()
	truncateAccountTables(t, db)

	repos := New(config.ConfigApp{}, db, nil)
	ctx := t.Context()
	userID, _, _, providerID := seedAccountFixtures(t, db)

	t.Run("user", func(t *testing.T) {
		user, err := repos.User.Get(ctx, userID)
		if err != nil {
			t.Fatalf("get: %v", err)
		}
		for name, c := range map[string]struct {
			got  json.RawMessage
			want any
		}{
			"notification_prefs": {user.NotificationPrefs, models.NotificationPrefs{}.WithDefaults()},
			"general_prefs":      {user.GeneralPrefs, models.GeneralPrefs{}.WithDefaults()},
			"sharing_prefs":      {user.SharingPrefs, models.SharingPrefs{}.WithDefaults()},
			"privacy_prefs":      {user.PrivacyPrefs, models.PrivacyPrefs{}.WithDefaults()},
		} {
			want, err := json.Marshal(c.want)
			if err != nil {
				t.Fatalf("%s: %v", name, err)
			}
			if string(c.got) != string(want) {
				t.Errorf("%s = %s, want defaults %s", name, c.got, want)
			}
		}

		// Saving one document must work while the others are still NULL.
		user, err = repos.User.UpdateGeneralPrefs(ctx, userID, user.GeneralPrefs)
		if err != nil {
			t.Fatalf("update general prefs: %v", err)
		}
		if len(user.NotificationPrefs) == 0 {
			t.Error("notification_prefs is empty after saving general_prefs")
		}
	})

	t.Run("provider", func(t *testing.T) {
		p, err := repos.Provider.Get(ctx, providerID)
		if err != nil {
			t.Fatalf("get: %v", err)
		}
		if string(p.Capabilities) != "{}" {
			t.Errorf("capabilities = %s, want {}", p.Capabilities)
		}
	})
}
