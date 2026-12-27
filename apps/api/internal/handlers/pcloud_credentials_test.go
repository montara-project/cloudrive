package handlers

import (
	"encoding/json"
	"testing"
)

func TestNormalizeStorageCredentials(t *testing.T) {
	const password = "  REPLACE_+&=%#?é漢🦊\"\\ : /  "
	raw, _ := json.Marshal(map[string]string{"email": "  User+qa@example.invalid \t", "password": password, "auth": " REPLACE_+% "})
	var got map[string]string
	if json.Unmarshal(normalizeStorageCredentials("pcloud", raw), &got) != nil || got["email"] != "User+qa@example.invalid" || got["password"] != password || got["auth"] != " REPLACE_+% " {
		t.Fatal("unexpected credentials transformation")
	}
	if string(normalizeStorageCredentials("smb", raw)) != string(raw) || normalizeStorageCredentials("pcloud", nil) != nil {
		t.Fatal("unrelated credentials changed")
	}
}
