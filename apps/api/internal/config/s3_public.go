package config

import (
	"net/url"
	"strings"
)

// PublicGateway exposes only the client-facing origin and signing region.
// Never fall back to the upstream S3 endpoint or publish credentials.
func (cfg ConfigS3) PublicGateway() map[string]string {
	region := strings.TrimSpace(cfg.Region)
	u, err := url.Parse(strings.TrimSpace(cfg.PublicEndpoint))
	if cfg.APIPort <= 0 || region == "" || err != nil ||
		(u.Scheme != "https" && u.Scheme != "http") || u.Hostname() == "" || u.User != nil ||
		(u.EscapedPath() != "" && u.EscapedPath() != "/") || u.RawQuery != "" || u.Fragment != "" {
		return map[string]string{}
	}
	return map[string]string{"endpoint": u.Scheme + "://" + u.Host, "region": region}
}
