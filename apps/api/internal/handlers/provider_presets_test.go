package handlers

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestProviderPresetEndpoint(t *testing.T) {
	for _, url := range []string{"https://s3.example.com/bucket", "https://user:pass@host", "https://s3.example.com?token=x", "https://host:66000", "file://host", "https://host#fragment"} {
		p := providerPreset{Kind: "s3", Name: "Studio", Region: "eu-west-1", Endpoint: url}
		if p.normalize() {
			t.Errorf("accepted invalid endpoint %s", url)
		}
	}
}

func TestCloudProviderPresets(t *testing.T) {
	for kind, name := range map[string]string{
		"proton_drive": "Proton Drive", "pcloud": "pCloud", "cloudgate": "CloudGate",
		"mega": "MEGA", "terabox": "TeraBox",
	} {
		p := providerPreset{Kind: kind, Name: "ignored"}
		if !p.normalize() || p.Name != name {
			t.Errorf("unexpected preset for %s: %+v", kind, p)
		}
		p.Endpoint = "https://example.com"
		if p.normalize() {
			t.Errorf("%s allowed a custom endpoint", kind)
		}
		custom := providerPreset{Kind: "s3", Name: strings.ToLower(name), Endpoint: p.Endpoint, Region: "us-east-1"}
		if custom.normalize() {
			t.Errorf("accepted reserved name %s", name)
		}
	}
}

func TestProviderPresets(t *testing.T) {
	f := setupScale(t)
	f.app.DB = f.db
	h := storageAccountHandler{app: f.app}
	f.api.Get("/presets", h.ProviderPresets)
	f.api.Post("/presets", h.ProviderPresets)
	request := func(ws uuid.UUID, body string, outsider bool, want int) []providerPreset {
		t.Helper()
		method := "GET"
		if body != "" {
			method = "POST"
		}
		req := httptest.NewRequest(method, "/presets?workspace_id="+ws.String(), strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if outsider {
			req.Header.Set("X-Outsider", "1")
		}
		res, err := f.api.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode != want {
			t.Fatalf("%s got %d want %d", method, res.StatusCode, want)
		}
		var result struct {
			Data []providerPreset `json:"data"`
		}
		if want == 200 {
			if err = json.NewDecoder(res.Body).Decode(&result); err != nil {
				t.Fatal(err)
			}
		}
		return result.Data
	}
	const custom = `[{"kind":"s3","name":"Studio","region":"us-east-1","endpoint":"https://S3.example.org/"}]`
	request(f.ws, "", true, 403)
	request(f.ws, custom, false, 403)
	f.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1 AND user_id=$2", f.org, f.uid)
	request(f.ws, `[{"kind":"invalid"}]`, false, 400)
	request(f.ws, custom, false, 200)
	request(f.ws, custom, false, 409)
	request(f.ws, `[{"kind":"b2"},{"kind":"b2"}]`, false, 409)
	got := request(f.ws, "", false, 200)
	if len(got) != 1 || got[0].Endpoint != "https://s3.example.org" {
		t.Fatal(got)
	}
	if other := request(f.other, "", false, 200); len(other) != 0 {
		t.Fatal(other)
	}
	request(f.ws, `[{"kind":"b2"}]`, false, 200)
}
