package repositories

import (
	"database/sql"
	"encoding/json"
	"testing"

	"cloudrive/api/internal/models"

	"github.com/google/uuid"
)

func TestScanUserNullPreferences(t *testing.T) {
	db, err := sql.Open("pgx", reposDatabase(t))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	id := uuid.New()
	row := db.QueryRowContext(t.Context(), `
        INSERT INTO users (id, email, first_name, notification_prefs, general_prefs, sharing_prefs, privacy_prefs)
        VALUES ($1, $2, 'Test', NULL, NULL, NULL, NULL)
        RETURNING `+userColumns, id, id.String()+"@example.com")
	user, err := scanUser(row)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name     string
		got      json.RawMessage
		defaults any
	}{
		{"notification", user.NotificationPrefs, models.NotificationPrefs{}.WithDefaults()},
		{"general", user.GeneralPrefs, models.GeneralPrefs{}.WithDefaults()},
		{"sharing", user.SharingPrefs, models.SharingPrefs{}.WithDefaults()},
		{"privacy", user.PrivacyPrefs, models.PrivacyPrefs{}.WithDefaults()},
	} {
		want, err := json.Marshal(tc.defaults)
		if err != nil {
			t.Fatal(err)
		}
		if string(tc.got) != string(want) {
			t.Errorf("%s preferences = %s, want %s", tc.name, tc.got, want)
		}
	}
}
