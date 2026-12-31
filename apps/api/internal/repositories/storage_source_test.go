package repositories

import (
	"encoding/json"
	"strings"
	"testing"

	"cloudrive/api/internal/models"
)

func TestFolderSourceNeverExposesLogin(t *testing.T) {
	raw := []byte(`{"host":"nas.local","share":"Team","port":"1445","domain":"OFFICE","username":"private-user","password":"private-pass"}`)
	got := folderSource(raw, []byte(`{"share":"Media","root_prefix":"docs"}`))
	if got == nil || *got != (models.FolderSource{Host: "nas.local", Share: "Media", Port: "1445", Domain: "OFFICE"}) {
		t.Fatalf("source = %+v", got)
	}
	if out, _ := json.Marshal(got); strings.Contains(string(out), "private-") {
		t.Fatalf("leaked login: %s", out)
	}
	if got = folderSource([]byte(`{"subfolder":"teams/design"}`), nil); got == nil || got.Subfolder != "teams/design" {
		t.Fatalf("local source = %+v", got)
	}
}

func TestS3SourceTransport(t *testing.T) {
	for _, tc := range []struct {
		secure, settings string
		insecure         bool
	}{
		{``, ``, false},
		{`,"secure":true`, ``, false},
		{`,"secure":"1"`, ``, false},
		{`,"secure":false`, ``, true},
		{`,"secure":"false"`, `{}`, true},
		{`,"secure":false`, `{"secure":true}`, false},
		{``, `{"secure":false}`, true},
	} {
		got := s3Source([]byte(`{"endpoint":"s3.example.org"`+tc.secure+`}`), []byte(tc.settings))
		if got == nil || got.Insecure != tc.insecure {
			t.Errorf("%s %s: got %+v, want insecure=%v", tc.secure, tc.settings, got, tc.insecure)
		}
	}
}
