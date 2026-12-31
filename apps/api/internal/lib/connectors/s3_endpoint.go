package connectors

import (
	"errors"
	"net"
	"net/netip"
	"strings"
	"syscall"
	"time"
)

// ErrEndpointBlocked rejects a dial to a non-public address. The message
// carries no address detail, so it leaks nothing about the target.
var ErrEndpointBlocked = errors.New("endpoint address is not allowed")

// metadataAddrs stay blocked even when private endpoints are allowed:
// cloud instance-metadata services reachable at fixed addresses.
var metadataAddrs = []netip.Addr{
	netip.MustParseAddr("169.254.169.254"),
	netip.MustParseAddr("fd00:ec2::254"),
	netip.MustParseAddr("fd20:ce::254"),
	netip.MustParseAddr("100.100.100.200"),
	netip.MustParseAddr("192.0.0.192"),
	netip.MustParseAddr("168.63.129.16"),
}

// alwaysBlockedPrefixes stay blocked even when private endpoints are allowed.
// ::/96 is IPv4-compatible; ::1 is excepted below (loopback, not always).
var alwaysBlockedPrefixes = []netip.Prefix{
	netip.MustParsePrefix("64:ff9b::/96"),
	netip.MustParsePrefix("64:ff9b:1::/48"),
	netip.MustParsePrefix("2002::/16"),
	netip.MustParsePrefix("::/96"),
	netip.MustParsePrefix("0.0.0.0/8"),
	netip.MustParsePrefix("240.0.0.0/4"),
}

var defaultBlockedPrefixes = []netip.Prefix{
	netip.MustParsePrefix("100.64.0.0/10"),
	netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("fec0::/10"),
}

var ipv6Loopback = netip.MustParseAddr("::1")

// endpointIPBlocked classifies one resolved address. Zone is stripped and
// IPv4-mapped IPv6 unmapped first, so neither form can slip through.
func endpointIPBlocked(ip netip.Addr, allowPrivate bool) bool {
	ip = ip.WithZone("").Unmap()
	if !ip.IsValid() {
		return true
	}
	for _, meta := range metadataAddrs {
		if ip == meta {
			return true
		}
	}
	if ip.IsUnspecified() || ip.IsMulticast() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() {
		return true
	}
	if ip != ipv6Loopback {
		for _, p := range alwaysBlockedPrefixes {
			if p.Contains(ip) {
				return true
			}
		}
	}
	if allowPrivate {
		return false
	}
	if ip.IsLoopback() || ip.IsPrivate() {
		return true
	}
	for _, p := range defaultBlockedPrefixes {
		if p.Contains(ip) {
			return true
		}
	}
	return false
}

// LiteralEndpointBlocked reports whether host is a blocked IP literal.
// Hostnames return false: only the dial-time check sees their addresses.
func LiteralEndpointBlocked(host string, allowPrivate bool) bool {
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	ip, err := netip.ParseAddr(strings.Trim(host, "[]"))
	if err != nil {
		return false
	}
	return endpointIPBlocked(ip, allowPrivate)
}

// guardedDialer checks the resolved IP at dial time via Control, which
// covers DNS names pointing inside and DNS rebinding between requests.
func guardedDialer(allowPrivate bool) *net.Dialer {
	return &net.Dialer{
		Timeout:   30 * time.Second,
		KeepAlive: 30 * time.Second,
		Control: func(_, address string, _ syscall.RawConn) error {
			host, _, err := net.SplitHostPort(address)
			if err != nil {
				return ErrEndpointBlocked
			}
			ip, err := netip.ParseAddr(host)
			if err != nil || endpointIPBlocked(ip, allowPrivate) {
				return ErrEndpointBlocked
			}
			return nil
		},
	}
}
