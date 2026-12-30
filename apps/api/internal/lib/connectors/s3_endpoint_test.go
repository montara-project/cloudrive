package connectors

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"sync/atomic"
	"testing"
)

func mustAddr(s string) netip.Addr { return netip.MustParseAddr(s) }

func TestEndpointIPBlocked(t *testing.T) {
	always := []string{
		"169.254.169.254", "fd00:ec2::254", "fd00:ec2::254%eth0", "fd20:ce::254",
		"100.100.100.200", "192.0.0.192", "168.63.129.16",
		"0.0.0.0", "0.0.0.1", "0.1.2.3", "::", "224.0.0.1", "ff02::1",
		"fe80::1", "169.254.1.1", "::ffff:169.254.169.254",
		"64:ff9b::169.254.169.254", "64:ff9b::1", "64:ff9b:1::1", "64:ff9b:1:ffff::1",
		"2002::1", "2002:7f00:1::1", "::127.0.0.1", "::1.2.3.4",
		"240.0.0.1", "255.255.255.255",
	}
	for _, s := range always {
		if !endpointIPBlocked(mustAddr(s), true) {
			t.Fatalf("%s: want blocked even with private allowed", s)
		}
		if !endpointIPBlocked(mustAddr(s), false) {
			t.Fatalf("%s: want blocked by default", s)
		}
	}
	byDefault := []string{
		"127.0.0.1", "::1", "10.0.0.5", "172.16.0.1", "192.168.1.1",
		"fd00::1", "fc00::1", "fec0::1", "feff:ffff::1",
		"100.64.0.1", "100.127.255.255", "198.18.0.0", "198.19.255.255",
		"::ffff:127.0.0.1", "::ffff:10.0.0.5",
	}
	for _, s := range byDefault {
		if !endpointIPBlocked(mustAddr(s), false) {
			t.Fatalf("%s: want blocked by default", s)
		}
		if endpointIPBlocked(mustAddr(s), true) {
			t.Fatalf("%s: want allowed when private endpoints are enabled", s)
		}
	}
	for _, s := range []string{"8.8.8.8", "100.128.0.1", "198.20.0.0", "fe00::1", "2606:4700:4700::1111"} {
		if endpointIPBlocked(mustAddr(s), false) || endpointIPBlocked(mustAddr(s), true) {
			t.Fatalf("%s: want allowed", s)
		}
	}
}

func TestLiteralEndpointBlocked(t *testing.T) {
	if !LiteralEndpointBlocked("127.0.0.1:9000", false) {
		t.Fatal("loopback literal with port: want blocked")
	}
	if LiteralEndpointBlocked("127.0.0.1:9000", true) {
		t.Fatal("loopback literal with port: want allowed when enabled")
	}
	if !LiteralEndpointBlocked("[::ffff:127.0.0.1]:9000", false) {
		t.Fatal("v4-mapped literal: want blocked")
	}
	if LiteralEndpointBlocked("s3.us-east-1.amazonaws.com", false) {
		t.Fatal("hostname: want not decided at literal check")
	}
	if LiteralEndpointBlocked("8.8.8.8", false) {
		t.Fatal("public literal: want allowed")
	}
}

// A hostname resolving to loopback must be blocked at dial time unless the
// server opted in. Control runs after resolution and before connect, so
// the blocked case needs no listener; the allowed case only proves the
// guard let the dial through (whatever answers or refuses afterwards).
func TestGuardedDialerBlocksHostnameResolvingInside(t *testing.T) {
	ctx := context.Background()
	_, err := guardedDialer(false).DialContext(ctx, "tcp", "localhost:9000")
	if !errors.Is(err, ErrEndpointBlocked) {
		t.Fatalf("hostname to loopback: got %v, want ErrEndpointBlocked", err)
	}
	conn, err := guardedDialer(true).DialContext(ctx, "tcp", "localhost:9000")
	if errors.Is(err, ErrEndpointBlocked) {
		t.Fatalf("hostname to loopback with opt-in: guard blocked the dial: %v", err)
	}
	if conn != nil {
		conn.Close()
	}
	// The metadata address stays blocked even with the opt-in.
	_, err = guardedDialer(true).DialContext(ctx, "tcp", "169.254.169.254:80")
	if !errors.Is(err, ErrEndpointBlocked) {
		t.Fatalf("metadata literal: got %v, want ErrEndpointBlocked", err)
	}
	// Test Connection surfaces the same sentinel for a metadata literal.
	raw, _ := json.Marshal(map[string]any{
		"endpoint": "169.254.169.254:80", "bucket": "ok-bucket",
		"access_key_id": "test-key", "secret_access_key": "test-secret",
		"region": "us-east-1", "secure": false,
	})
	meta := TestS3Connection(ctx, AccountInput{AllowPrivateEndpoints: true}, raw)
	if !errors.Is(meta, ErrEndpointBlocked) {
		t.Fatalf("metadata literal via TestS3Connection: got %v, want ErrEndpointBlocked", meta)
	}
	// A hostname resolving inside surfaces the same sentinel end to end:
	// the dial is refused by Control before any connection is attempted.
	rawLocal, _ := json.Marshal(map[string]any{
		"endpoint": "localhost:1", "bucket": "ok-bucket",
		"access_key_id": "test-key", "secret_access_key": "test-secret",
		"region": "us-east-1", "secure": false,
	})
	blockedHost := TestS3Connection(ctx, AccountInput{}, rawLocal)
	if !errors.Is(blockedHost, ErrEndpointBlocked) {
		t.Fatalf("hostname to loopback via TestS3Connection: got %v, want ErrEndpointBlocked", blockedHost)
	}
}

// transferRemove must use the guarded transport: with the setting off its
// signed DELETE never reaches a loopback endpoint (0 requests).
func TestTransferRemoveBlockedEndpointSendsNoRequest(t *testing.T) {
	var requests atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		w.WriteHeader(http.StatusNoContent)
	}))
	defer srv.Close()
	endpoint := strings.Replace(strings.TrimPrefix(srv.URL, "http://"), "127.0.0.1", "localhost", 1)
	conn, err := newS3Connector(AccountInput{}, Credentials{
		"endpoint": endpoint, "access_key_id": "test", "secret_access_key": "test",
		"bucket": "bucket", "region": "us-east-1", "secure": false,
	})
	if err != nil {
		t.Fatalf("newS3Connector: %v", err)
	}
	node := transferNode{Object: Object{Key: "thing", ETag: "abc123"}}
	if err := conn.transferRemove(context.Background(), node); err == nil {
		t.Fatal("transferRemove to blocked endpoint: want error")
	}
	if got := requests.Load(); got != 0 {
		t.Fatalf("server requests: got %d, want 0", got)
	}
}
