package handlers

import (
	"encoding/json"
	"github.com/google/uuid"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestDirectoryNames(t *testing.T) {
	for _, names := range [][]string{{" "}, {"one", "one"}, {strings.Repeat("x", 61)}} {
		if validNames(names) {
			t.Fatal("accepted invalid label")
		}
	}
	if !validNames([]string{"Studio", "Café"}) {
		t.Fatal("rejected valid labels")
	}
}

func TestDirectorySync(t *testing.T) {
	f := setupScale(t)
	h := storageAccountHandler{app: f.app}
	f.api.Get("/prefs", h.Directory)
	f.api.Put("/prefs", h.Directory)
	request := func(ws uuid.UUID, body string, outsider bool, status int) directoryPreferences {
		t.Helper()
		method := "GET"
		if body != "" {
			method = "PUT"
		}
		req := httptest.NewRequest(method, "/prefs?workspace_id="+ws.String(), strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if outsider {
			req.Header.Set("X-Outsider", "1")
		}
		res, err := f.api.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode != status {
			t.Fatalf("%s got %d, want %d", method, res.StatusCode, status)
		}
		var result struct {
			Data directoryPreferences `json:"data"`
		}
		if status == 200 {
			if err = json.NewDecoder(res.Body).Decode(&result); err != nil {
				t.Fatal(err)
			}
		}
		return result.Data
	}
	id := uuid.New()
	body := `{"revision":0,"labels":{"` + id.String() + `":["Work"]},"views":[{"name":"Clients","view":{"q":"client","provider":"","pool":"","status":"","filter":"","group":"","sort":"status","dir":"asc","label":"Work"}}]}`
	request(f.ws, body, true, 403)
	request(f.ws, "{}", false, 400)
	request(f.ws, body, false, 200)
	request(f.ws, body, false, 409)
	saved := request(f.ws, "", false, 200)
	if saved.Revision != 1 || saved.Labels[id][0] != "Work" || saved.Views[0].View["q"] != "client" {
		t.Fatal(saved)
	}
	if other := request(f.other, "", false, 200); other.Revision != 0 || len(other.Labels) > 0 {
		t.Fatal(other)
	}
	request(f.ws, `{"revision":1,"labels":{},"views":[]}`, false, 200)
	if cleared := request(f.ws, "", false, 200); cleared.Revision != 2 || len(cleared.Views) > 0 {
		t.Fatal(cleared)
	}
}
