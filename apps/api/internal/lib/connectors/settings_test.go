package connectors

import (
	"context"
	"github.com/google/uuid"
	"testing"
)

func TestSettingsRefresh(t *testing.T) {
	version := int64(1)
	raw := `{"endpoint":"old.example.org","access_key_id":"test","secret_access_key":"test","bucket":"old"}`
	r := Registry{Version: func() int64 { return version }, Credentials: func(context.Context, uuid.UUID) ([]byte, error) { return []byte(raw), nil }}
	a := AccountInput{ID: uuid.New()}
	get := func() *s3Connector {
		c, err := r.For(t.Context(), a, "s3_compatible", "s3_compatible")
		if err != nil {
			t.Fatal(err)
		}
		return c.(*s3Connector)
	}
	first := get()
	version++
	a.Settings = []byte(`{"bucket":"new","root_prefix":"docs/"}`)
	if c := get(); c == first || c.bucket != "new" || c.fullKey("a") != "docs/a" {
		t.Fatal("stale settings")
	}
	version++
	raw = `{"endpoint":"new.example.org","access_key_id":"test","secret_access_key":"test"}`
	if get().client.EndpointURL().Host != "new.example.org" {
		t.Fatal("stale credentials")
	}
	for _, p := range []string{"mega", "pcloud"} {
		if ValidSettings(p, []byte(`{"root_prefix":"../"}`)) {
			t.Fatal("unsafe root")
		}
	}
}
