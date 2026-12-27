package config

import "testing"

func TestPublicGateway(t *testing.T) {
	cfg := ConfigS3{APIPort: 9000, Endpoint: "https://upstream.invalid", Region: "local-1"}
	for _, origin := range []string{"", "bad", "ftp://example.org", "https://user@example.org", "https://example.org/path", "https://example.org/?token=x"} {
		cfg.PublicEndpoint = origin
		if len(cfg.PublicGateway()) != 0 {
			t.Fatalf("published %q", origin)
		}
	}
	cfg.PublicEndpoint = "https://example.org:9000/"
	if got := cfg.PublicGateway(); len(got) != 2 || got["region"] != "local-1" || got["endpoint"] != "https://example.org:9000" {
		t.Fatal(got)
	}
	cfg.APIPort = 0
	if len(cfg.PublicGateway()) != 0 {
		t.Fatal("disabled gateway")
	}
	cfg.APIPort = 9000
	cfg.Region = ""
	if len(cfg.PublicGateway()) != 0 {
		t.Fatal("missing region")
	}
}
