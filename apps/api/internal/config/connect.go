package config

import (
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"strings"
)

// ConnectApp is an app that may ask a user for a bucket (docs/connect.md).
type ConnectApp struct {
	ClientID    string
	Name        string
	RedirectURI string
}

// RootPrefix is the folder the app gets inside the storage account.
func (a ConnectApp) RootPrefix() string { return a.Name + "/" }

var (
	connectClientID = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,39}$`)
	// The name becomes a folder, so it holds no separators.
	connectName = regexp.MustCompile(`^[A-Za-z0-9](?:[A-Za-z0-9 _-]{0,62}[A-Za-z0-9])?$`)
)

// ParseConnectApps reads "client_id|name|redirect_uri" entries.
func ParseConnectApps(entries []string) ([]ConnectApp, error) {
	apps := make([]ConnectApp, 0, len(entries))
	for _, entry := range entries {
		parts := strings.Split(entry, "|")
		if len(parts) != 3 {
			return nil, fmt.Errorf("%q is not client_id|name|redirect_uri", entry)
		}
		app := ConnectApp{strings.TrimSpace(parts[0]), strings.TrimSpace(parts[1]), strings.TrimSpace(parts[2])}
		if !connectClientID.MatchString(app.ClientID) {
			return nil, fmt.Errorf("client id %q: use 2 to 40 lowercase letters, digits and dashes", app.ClientID)
		}
		if !connectName.MatchString(app.Name) {
			return nil, fmt.Errorf("name %q: use up to 64 letters, digits, spaces, dashes and underscores", app.Name)
		}
		if !validRedirect(app.RedirectURI) {
			return nil, fmt.Errorf("redirect uri %q must be an https URL without a query, fragment or credentials", app.RedirectURI)
		}
		// The name is the folder, so sharing it would share the files.
		if slices.ContainsFunc(apps, func(other ConnectApp) bool {
			return other.ClientID != app.ClientID && strings.EqualFold(other.Name, app.Name)
		}) {
			return nil, fmt.Errorf("name %q is used by two client ids", app.Name)
		}
		apps = append(apps, app)
	}
	return apps, nil
}

// validRedirect accepts https, and plain http on this machine only.
func validRedirect(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return false
	}
	local := u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1"
	return u.Scheme == "https" || (u.Scheme == "http" && local)
}

// ConnectApp finds the app registered with exactly this client id and redirect.
func (c Config) ConnectApp(clientID, redirectURI string) (ConnectApp, bool) {
	for _, app := range c.ConnectApps {
		if app.ClientID == clientID && app.RedirectURI == redirectURI {
			return app, true
		}
	}
	return ConnectApp{}, false
}
