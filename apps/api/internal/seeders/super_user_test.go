package seeders

import (
	"strings"
	"testing"
)

func TestValidateSuperUser(t *testing.T) {
	cases := []struct {
		email, password string
		ok              bool
	}{
		{"admin@mail.com", "password123", true},
		{"admin@mail.com", "12345678", true},
		{"admin@mail.com", strings.Repeat("a", MaxPasswordLen), true},
		{"admin@mail.com", "short7", false},
		{"admin@mail.com", strings.Repeat("a", MaxPasswordLen+1), false},
		{"admin@mail.com", "", false},
		{"not-an-email", "password123", false},
		{"Admin <admin@mail.com>", "password123", false},
		{"", "password123", false},
	}

	for _, c := range cases {
		if err := ValidateSuperUser(c.email, c.password); (err == nil) != c.ok {
			t.Errorf("ValidateSuperUser(%q, %q) = %v, want ok=%v", c.email, c.password, err, c.ok)
		}
	}
}
