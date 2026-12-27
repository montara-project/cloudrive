package connectors

import (
	"errors"
	"fmt"
	"log/slog"
	"strings"
)

var errPCBackoff = fmt.Errorf("pCloud login cooldown: %w", ErrDenied)
var errPCRegion = errors.New("invalid pCloud region")

type pcFailure struct {
	code        int
	region      string
	phase, mode string
	cause       error
}

func (e *pcFailure) Error() string { return fmt.Sprintf("pCloud result %d: %v", e.code, e.cause) }
func (e *pcFailure) Unwrap() error { return e.cause }

// Treat upstream text as untrusted. Keep known diagnostics verbatim and
// suppress arbitrary values, including echoed credentials and signed URLs.
func pcLogMessage(raw string) string {
	switch strings.ToLower(strings.TrimSuffix(raw, ".")) {
	case "log in required", "log in failed", "login failed", "invalid username or password", "invalid email or password", "wrong username or password", "access denied", "access denied. you do not have permissions to preform this operation", "directory does not exist", "too many login tries from this ip address", "internal error. try again later", "two-factor authentication required", "two factor authentication required", "two-factor authentication is required", "two-factor authentication required for this account", "user is registered in another region", "user is registered in another location", "wrong location", "wrong region", "account verification required", "invalid auth token", "invalid token", "invalid 'auth' provided":
		return raw
	case "":
		return "[missing]"
	default:
		return "[redacted: unrecognized provider message]"
	}
}

// https://docs.pcloud.com/methods/oauth_2.0/authorize.html
func (out pcResponse) region() string {
	id := out.Location.ID
	if id == 0 {
		id = out.LocationID
	}
	switch id {
	case 1:
		return "United States"
	case 2:
		return "Europe"
	}
	for _, host := range []string{out.Location.API, out.Location.Hostname, out.Hostname} {
		switch host {
		case "api.pcloud.com":
			return "United States"
		case "eapi.pcloud.com":
			return "Europe"
		}
	}
	return ""
}

func (c *pcloudConnector) failure(method, phase string, out pcResponse) error {
	code := *out.Result
	region := out.region()
	mode := "api_token"
	if c.password != "" {
		mode = "password"
	}
	slog.Warn("pCloud API failure", "phase", phase, "mode", mode, "host", c.host, "method", method, "result", code, "error", pcLogMessage(out.Error), "region_hint", region)
	var cause error
	switch code {
	case 1000, 2000, 2003, 2094, 2205, 2229, 2297, 2306, 2321, 2330, 4000:
		cause = ErrDenied
	case 2002, 2005, 2009, 2095:
		cause = ErrMissing
	case 2008:
		cause = ErrPCQuota
	case 2004:
		cause = ErrCollision
	case 2001, 2010, 2043:
		cause = ErrInvalidPath
	default:
		cause = errPCResponse
	}
	return &pcFailure{code: code, region: region, phase: phase, mode: mode, cause: cause}
}

// PCloudConnectMessage is safe to render. Never forward upstream text.
// userinfo/listfolder docs cover common codes. Additional authentication
// states follow pcloudcom/console-client, pclsync/pdiff.c.
func PCloudConnectMessage(err error) string {
	var e *pcFailure
	if errors.As(err, &e) {
		msg := "Request rejected. Check your pCloud account settings."
		switch e.code {
		case 1000:
			msg = "Login required. Provide a valid API auth token or email and password."
		case 2000:
			msg = "Login failed. Check the region and your pCloud credentials. If you signed up with Google, use Forgot password on pCloud to set a separate password."
			if e.phase == "token_quota" {
				msg = "pCloud rejected the API token during the quota check. Check the token and data region."
				if e.mode == "password" {
					msg = "pCloud issued a login token but rejected it during the quota check. Check the session in pCloud."
				}
			}
		case 2003:
			msg = "Access denied. Check account and folder permissions."
		case 2005:
			msg = "The root_prefix folder was not found. Check its path or leave Settings empty."
		case 2008:
			msg = "Storage quota exceeded."
		case 2205, 2229:
			msg = "Session expired. Sign in again or replace your API auth token."
		case 2297:
			msg = "Two-step verification is required. This form cannot submit a verification code. Use a valid pCloud API auth token."
		case 2306:
			msg = "Account verification is required. Sign in on pCloud to complete verification."
		case 2321:
			msg = "Wrong region. Check the data region in your pCloud account settings."
		case 2330:
			msg = "Your account is moving between regions. Wait for pCloud to finish."
		case 4000:
			msg = "Too many login attempts from this server. Wait before trying again."
		case 5000:
			msg = "Internal provider error. Try again later."
		}
		if e.region != "" && (e.code == 2321 || e.code == 2000) {
			msg = "Select " + e.region + " as your pCloud data region and retry."
		}
		return fmt.Sprintf("pCloud (%d): %s", e.code, msg)
	}
	switch {
	case errors.Is(err, errPCBackoff):
		return "pCloud login paused for 60 seconds after the previous attempt. No new request was sent."
	case errors.Is(err, errPCRegion):
		return "Choose Europe or United States as the pCloud data region."
	case errors.Is(err, ErrMissing):
		return "pCloud root_prefix folder not found. Check its spelling and case or leave Settings empty."
	case errors.Is(err, ErrInvalidPath), errors.Is(err, ErrCollision):
		return "Check the pCloud root_prefix. Use an exact relative folder path without leading or trailing slashes."
	case errors.Is(err, ErrDenied):
		return "pCloud authentication failed. Check the region and your API auth token or email and password."
	default:
		return "Cloudrive could not verify the pCloud response. Try again later."
	}
}
