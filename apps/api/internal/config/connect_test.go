package config

import "testing"

func TestParseConnectApps(t *testing.T) {
	apps, err := ParseConnectApps([]string{
		"tera-router|Tera Router|https://app.example.com/settings/storage",
		"tera-router|Tera Router|http://localhost:3001/settings/storage",
	})
	if err != nil || len(apps) != 2 || apps[0].RootPrefix() != "Tera Router/" {
		t.Fatal(apps, err)
	}
	cfg := Config{ConnectApps: apps}
	if _, ok := cfg.ConnectApp("tera-router", "http://localhost:3001/settings/storage"); !ok {
		t.Fatal("the second redirect is registered too")
	}
	for _, redirect := range []string{"https://app.example.com/settings/storage/", "https://app.example.com/settings/storage?x=1", "https://evil.example/settings/storage", ""} {
		if _, ok := cfg.ConnectApp("tera-router", redirect); ok {
			t.Errorf("%q was accepted", redirect)
		}
	}
	for _, entry := range []string{
		"tera|Tera", "Tera|Tera|https://a.example/", "tera|../up|https://a.example/", "tera|a/b|https://a.example/", "tera||https://a.example/",
		"tera|Tera|http://a.example/", "tera|Tera|https://u:p@a.example/", "tera|Tera|https://a.example/#x", "tera|Tera|javascript:alert(1)",
	} {
		if _, err := ParseConnectApps([]string{entry}); err == nil {
			t.Errorf("%q was accepted", entry)
		}
	}
	if _, err := ParseConnectApps([]string{"tera|Tera|https://a.example/", "other|tera|https://b.example/"}); err == nil {
		t.Error("two apps share one folder")
	}
}
