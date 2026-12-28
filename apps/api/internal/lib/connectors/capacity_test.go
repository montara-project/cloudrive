package connectors

import (
	"errors"
	"net/http"
	"testing"
)

func TestGoogleCapacity(t *testing.T) {
	full := poolJSON{"limit": "100", "usage": "60", "usageInDrive": "40", "usageInDriveTrash": "10"}
	for name, tc := range map[string]struct {
		email string
		quota poolJSON
		info  any
		kind  string
		total bool
	}{
		"gmail":        {"a@gmail.com", full, nil, "personal", true},
		"unlimited":    {"a@gmail.com", poolJSON{"usage": "60"}, nil, "unlimited", false},
		"organization": {"a@corp.test", full, poolJSON{"email": "a@corp.test", "hd": "corp.test"}, "organization", false},
		"no proof":     {"a@corp.test", full, 403, "unverified", false},
	} {
		t.Run(name, func(t *testing.T) {
			ctx, c := poolMock(t, map[string]any{"/about": poolAbout(tc.email, tc.quota), "/oauth2/v2/userinfo": tc.info})
			got, err := c.Capacity(ctx)
			if err != nil || got.Identity != "p1" || got.Kind != tc.kind || got.Used != 60 || (got.Total != nil) != tc.total {
				t.Fatalf("%+v %v", got, err)
			}
			if tc.quota["usageInDrive"] == nil && (got.Drive != nil || got.Trash != nil) {
				t.Fatal("unknown values must stay unknown")
			}
			if tc.quota["usageInDrive"] != nil && (*got.Drive != 40 || *got.Trash != 10) {
				t.Fatalf("%+v", got)
			}
		})
	}
	for status, want := range map[int]error{http.StatusUnauthorized: ErrGoogleAccountDenied, 500: ErrPoolUnavailable, 429: ErrGoogleQuota} {
		ctx, c := poolMock(t, map[string]any{"/about": status})
		if _, err := c.Capacity(ctx); !errors.Is(err, want) {
			t.Errorf("%d: %v", status, err)
		}
	}
	ctx, c := poolMock(t, map[string]any{"/about": poolAbout("a@gmail.com", poolJSON{"limit": "5"})})
	if _, err := c.Capacity(ctx); err == nil {
		t.Error("missing usage is not zero usage")
	}
}
