package main

import "testing"

func TestS3ClientEndpoint(t *testing.T) {
	const public = "https://s3.example.org"
	const internal = "http://api:9000"
	t.Setenv("S3_PUBLIC_ENDPOINT", public)
	t.Setenv("S3_INTERNAL_ENDPOINT", internal)
	for mode, want := range map[string]string{"": public, "public": public, "internal": internal, "typo": internal} {
		t.Setenv("S3_GATEWAY_MODE", mode)
		if got := s3ClientEndpoint(); got != want {
			t.Fatalf("%q: got %q want %q", mode, got, want)
		}
	}
}
