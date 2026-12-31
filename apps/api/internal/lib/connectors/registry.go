package connectors

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"sync"

	"cloudrive/api/internal/lib/provideroauth"
	"cloudrive/api/internal/oauth"

	"github.com/google/uuid"
	"golang.org/x/oauth2"
	"golang.org/x/sync/singleflight"
)

// Credentials is the decrypted content of a storage account's vault row,
// unmarshalled per protocol by the connector constructors.
type Credentials map[string]any

func parseCredentials(accountID, credentialsJSON string) (Credentials, error) {
	if credentialsJSON == "" {
		return nil, fmt.Errorf("storage account %s has no decrypted credentials", accountID)
	}

	var creds Credentials
	if err := json.Unmarshal([]byte(credentialsJSON), &creds); err != nil {
		return nil, fmt.Errorf("parse credentials for account %s: %w", accountID, err)
	}

	return creds, nil
}

func (c Credentials) string(key string) string {
	v, _ := c[key].(string)
	return v
}

// bool reads a boolean credential that may be stored as JSON bool or string.
func (c Credentials) bool(key string) bool {
	switch v := c[key].(type) {
	case bool:
		return v
	case string:
		return v == "true" || v == "1"
	default:
		return false
	}
}

// OAuth reads the credential keys an oauth2.TokenSource needs. The zero
// RefreshToken makes callers fail closed (connectors require it).
func (c Credentials) OAuth() provideroauth.Credentials {
	var expiresAt string
	if v, ok := c["expires_at"].(string); ok {
		expiresAt = v
	}
	var scope string
	if v, ok := c["scope"].(string); ok {
		scope = v
	}
	var tokenType string
	if v, ok := c["token_type"].(string); ok {
		tokenType = v
	}
	return provideroauth.Credentials{
		AccessToken:  c.string("access_token"),
		RefreshToken: c.string("refresh_token"),
		ExpiresAt:    expiresAt,
		Scope:        scope,
		TokenType:    tokenType,
	}
}

// AccountInput is what a connector needs to reach the backing storage: the
// account identity plus its settings JSON (endpoint overrides, root paths).
type AccountInput struct {
	ID       uuid.UUID
	Settings json.RawMessage
	// AllowPrivateEndpoints is server configuration, never account JSON:
	// the registry overwrites it from its own setting on every build.
	AllowPrivateEndpoints bool
}

// entry ties one cached connector to the accountsVersion generation it was
// built from; a mismatch on lookup rebuilds the connector.
type entry struct {
	transferIdentity TransferIdentity
	version          int64
	conn             Connector
}

// Registry builds and caches connectors for connected storage accounts. One
// connector serves every request for its account — implementations are safe
// for concurrent use, and token refresh is serialised per account by the
// OAuth manager — so vault credentials are decrypted only on cache misses.
// It is a factory, not a lookup table, because protocol and slug come from
// the provider catalog at call time.
type Registry struct {
	// GoogleClientID/Secret are the OAuth client credentials used to refresh
	// Google Drive access tokens.
	GoogleClientID     string
	GoogleClientSecret string
	// OneDrive/Dropbox OAuth client credentials for their connectors.
	OneDriveClientID     string
	OneDriveClientSecret string
	OneDriveTenant       string
	DropboxClientID      string
	DropboxClientSecret  string
	// AuthBaseURL derives provider OAuth redirect URLs (AUTH_BASE_URL).
	AuthBaseURL string
	// StagingDir is where multipart parts for non-passthrough backends are
	// buffered before being joined on complete.
	StagingDir string
	// AllowPrivateEndpoints permits S3 and SMB dials to loopback/private addresses
	// (self-hosted MinIO, NAS shares); metadata/link-local stay blocked.
	AllowPrivateEndpoints bool

	// Credentials fetches the decrypted vault credentials JSON of one
	// account; called only on connector cache misses.
	Credentials func(ctx context.Context, accountID uuid.UUID) ([]byte, error)
	// Version reports the storage-account generation; a cached connector
	// whose entry no longer matches is rebuilt from the current vault row.
	Version func() int64
	// Tokens keeps OAuth access tokens valid and persists rotations; nil in
	// unit tests, where connectors refresh in memory only.
	Tokens *oauth.Manager

	mu    sync.RWMutex
	cache map[uuid.UUID]entry

	folders    folderCache        // continued S3 listings
	completing singleflight.Group // running CompleteMultipartUpload calls
}

// For returns a cached connector for the account, building it from freshly
// decrypted vault credentials on a miss. The version check invalidates
// lazily per account: when any account row changes, the next lookup of an
// account rebuilds its connector from the current vault row, so a mutation
// can never keep serving a stale connector.
func (r *Registry) For(ctx context.Context, account AccountInput, protocol, slug string) (Connector, error) {
	var version int64
	if r.Version != nil {
		version = r.Version()
	}

	// A database root restriction must take effect even if the account version
	// has not propagated to this process yet.
	matches := func(e entry) bool {
		if e.version != version {
			return false
		}
		if g, google := e.conn.(*gdriveConnector); google {
			root, err := googleRoot(account.Settings)
			return err == nil && root == g.rootFolder && slug == "google_drive"
		}
		return slug != "google_drive"
	}
	r.mu.RLock()
	e, ok := r.cache[account.ID]
	r.mu.RUnlock()
	if ok && matches(e) {
		return e.conn, nil
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	if e, ok := r.cache[account.ID]; ok && matches(e) {
		return e.conn, nil
	}

	if r.Credentials == nil {
		return nil, fmt.Errorf("connectors: registry has no credentials loader for account %s", account.ID)
	}
	raw, err := r.Credentials(ctx, account.ID)
	if err != nil {
		return nil, fmt.Errorf("connectors: load credentials for account %s: %w", account.ID, err)
	}

	creds, err := parseCredentials(account.ID.String(), string(raw))
	if err != nil {
		return nil, err
	}

	account.AllowPrivateEndpoints = r.AllowPrivateEndpoints
	var conn Connector
	switch protocol {
	case "s3_compatible":
		conn, err = newS3Connector(account, creds)
	case "local":
		conn, err = NewLocalConnector(creds)
	case "smb":
		conn, err = newSMBConnector(account, creds, r.StagingDir)
	case "oauth2_cloud":
		switch slug {
		case "google_drive":
			conn, err = newGoogleDriveConnector(r, account, creds)
		case "dropbox":
			conn, err = newDropboxConnector(r, account, creds)
		case "onedrive":
			conn, err = newOneDriveConnector(r, account, creds)
		default:
			return nil, fmt.Errorf("provider %q is not supported by the S3 gateway", slug)
		}
	default:
		return nil, fmt.Errorf("protocol %q is not supported by the S3 gateway", protocol)
	}
	if err != nil {
		return nil, err
	}

	if r.cache == nil {
		r.cache = map[uuid.UUID]entry{}
	}
	r.cache[account.ID] = entry{version: version, conn: conn, transferIdentity: transferIdentity(account, protocol, slug, creds)}
	return conn, nil
}

// Forget evicts a disconnected account and its cached credentials.
func (r *Registry) Forget(id uuid.UUID) {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.cache, id)
	takeParents(id.String())
}

// tokenSource returns the OAuth manager's managed token source when wired,
// falling back to the provider config's in-memory source (unit tests). The
// managed source refreshes just-in-time under the account's singleflight and
// persists rotated tokens back into the vault.
func (r *Registry) tokenSource(accountID uuid.UUID, slug string, creds provideroauth.Credentials, conf *oauth2.Config) oauth2.TokenSource {
	if r.Tokens != nil {
		return r.Tokens.TokenSource(accountID, slug, creds)
	}
	return conf.TokenSource(context.Background(), creds.ToOAuth2Token())
}

// Flow returns the OAuth flow for an oauth2_cloud provider slug, or nil when
// the provider is not an OAuth provider or its client credentials are unset.
func (r *Registry) Flow(slug string) provideroauth.Flow {
	switch slug {
	case "google_drive":
		return provideroauth.NewGoogleDriveFlow(
			provideroauth.Client{ClientID: r.GoogleClientID, ClientSecret: r.GoogleClientSecret},
			r.AuthBaseURL, http.DefaultClient,
		)
	case "onedrive":
		return provideroauth.NewOneDriveFlow(
			provideroauth.Client{ClientID: r.OneDriveClientID, ClientSecret: r.OneDriveClientSecret, Tenant: r.OneDriveTenant},
			r.AuthBaseURL,
		)
	case "dropbox":
		return provideroauth.NewDropboxFlow(
			provideroauth.Client{ClientID: r.DropboxClientID, ClientSecret: r.DropboxClientSecret},
			r.AuthBaseURL, http.DefaultClient,
		)
	default:
		return nil
	}
}
