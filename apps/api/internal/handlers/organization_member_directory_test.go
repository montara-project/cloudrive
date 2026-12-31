package handlers

import (
	"encoding/json"
	"net/http/httptest"
	"testing"
)

func TestOrganizationMemberDirectory(t *testing.T) {
	f := setupScale(t)
	h := organizationMemberHandler{app: f.app}
	f.api.Get("/organizations/:orgId/members", h.List)
	for _, tc := range []struct{ prefs, want string }{
		{`{}`, "Test Member"},
		{`{"show_profile":false}`, ""},
		{`{"appear_in_search":false}`, ""},
	} {
		f.exec("UPDATE users SET last_name='Member',privacy_prefs=$2 WHERE id=$1", f.uid, tc.prefs)
		resp, err := f.api.Test(httptest.NewRequest("GET", "/organizations/"+f.org.String()+"/members", nil))
		if err != nil {
			t.Fatal(err)
		}
		var body struct {
			Data []struct {
				DisplayName string `json:"display_name"`
			} `json:"data"`
		}
		err = json.NewDecoder(resp.Body).Decode(&body)
		resp.Body.Close()
		if err != nil || resp.StatusCode != 200 || len(body.Data) != 1 || body.Data[0].DisplayName != tc.want {
			t.Fatalf("%s: status %d data %v err %v", tc.prefs, resp.StatusCode, body, err)
		}
	}
}
