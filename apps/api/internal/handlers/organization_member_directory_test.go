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
	email := f.uid.String() + "@example.invalid"
	for _, tc := range []struct{ prefs, want, wantEmail string }{
		{`{}`, "Test Member", email},
		{`{"show_profile":false}`, "", ""},
		{`{"appear_in_search":false}`, "", ""},
	} {
		f.exec("UPDATE users SET last_name='Member',privacy_prefs=$2 WHERE id=$1", f.uid, tc.prefs)
		resp, err := f.api.Test(httptest.NewRequest("GET", "/organizations/"+f.org.String()+"/members", nil))
		if err != nil {
			t.Fatal(err)
		}
		var body struct {
			Data []struct {
				DisplayName string `json:"display_name"`
				Email       string `json:"email"`
			} `json:"data"`
		}
		err = json.NewDecoder(resp.Body).Decode(&body)
		resp.Body.Close()
		if err != nil || resp.StatusCode != 200 || len(body.Data) != 1 || body.Data[0].DisplayName != tc.want || body.Data[0].Email != tc.wantEmail {
			t.Fatalf("%s: status %d data %v err %v", tc.prefs, resp.StatusCode, body, err)
		}
	}
}

func TestWorkspaceMemberDirectoryEmail(t *testing.T) {
	f := setupScale(t)
	h := workspaceMemberHandler{app: f.app}
	f.api.Get("/workspaces/:wsId/members", h.List)
	f.exec("INSERT INTO workspace_members(workspace_id,organization_id,user_id,role) VALUES($1,$2,$3,'member')", f.ws, f.org, f.uid)
	email := f.uid.String() + "@example.invalid"
	for _, tc := range []struct{ prefs, wantEmail string }{
		{`{}`, email},
		{`{"show_profile":false}`, ""},
	} {
		f.exec("UPDATE users SET privacy_prefs=$2 WHERE id=$1", f.uid, tc.prefs)
		resp, err := f.api.Test(httptest.NewRequest("GET", "/workspaces/"+f.ws.String()+"/members", nil))
		if err != nil {
			t.Fatal(err)
		}
		var body struct {
			Data []struct {
				Email string `json:"email"`
			} `json:"data"`
		}
		err = json.NewDecoder(resp.Body).Decode(&body)
		resp.Body.Close()
		if err != nil || resp.StatusCode != 200 || len(body.Data) != 1 || body.Data[0].Email != tc.wantEmail {
			t.Fatalf("%s: status %d data %v err %v", tc.prefs, resp.StatusCode, body, err)
		}
	}
}
