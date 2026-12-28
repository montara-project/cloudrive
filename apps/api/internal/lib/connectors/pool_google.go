package connectors

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"
)

// ErrPoolUnavailable replaces every unclassified Google failure. Provider
// bodies, folder IDs and token details never reach the caller.
var ErrPoolUnavailable = errors.New("Google Drive is temporarily unavailable")

// GooglePoolSource reads folders shared between Google My Drive accounts. It
// never writes to Drive and only accepts accounts with the default root.
type GooglePoolSource interface {
	PoolInspect(ctx context.Context, folderID string) (PoolFolder, error)
	PoolList(ctx context.Context, folderID, token string) (PoolPage, error)
	PoolDiscover(ctx context.Context, token string) (PoolPage, error)
}

// PoolIdentity is a Google user. PermissionID is stable and unique per user;
// Email may be empty for an owner who hides it.
type PoolIdentity struct {
	PermissionID, Email, Name string
}

type PoolQuota struct {
	Total, Usage, Free int64
	// LimitKnown is false for unlimited, organization or unverified storage.
	// Total, Usage and Free are then zero and must not count as capacity.
	LimitKnown bool
	// Organization marks a Workspace account, whose quota Google may report
	// for the whole organization instead of the user.
	Organization bool
}

// PoolFolder is one account's current view of a pool folder.
type PoolFolder struct {
	PoolFile
	// InMyDrive is true only when this account owns the folder and its
	// parents reach this account's My Drive root.
	InMyDrive bool
	Account   PoolIdentity
	Quota     PoolQuota
}

type PoolFile struct {
	ID, Name, MimeType, ParentID string
	Size                         *int64 // nil when Google reports no size, as for folders
	ModifiedAt                   time.Time
	Owner                        PoolIdentity
	Folder, OwnedByMe, Shared    bool
	CanDownload, CanListChildren bool
	CanAddChildren               bool
}

type PoolPage struct {
	Folder PoolFile // the listed folder; empty for PoolDiscover
	Items  []PoolFile
	Next   string
	// Partial means entries are missing, so absence proves nothing.
	Partial bool
}

const poolFields = "id,name,mimeType,parents,trashed,driveId,size,modifiedTime,ownedByMe,shared,owners(permissionId,emailAddress,displayName),capabilities(canDownload,canListChildren,canAddChildren)"

type poolUser struct{ PermissionID, EmailAddress, DisplayName string }

func (u poolUser) identity() PoolIdentity {
	return PoolIdentity{PermissionID: u.PermissionID, Email: u.EmailAddress, Name: u.DisplayName}
}

type poolMetadata struct {
	ID, Name, MimeType, DriveID string
	Parents                     []string
	Trashed, OwnedByMe          *bool
	Shared                      bool
	Size                        *int64 `json:",string"`
	ModifiedTime                time.Time
	Owners                      []poolUser
	Capabilities                struct{ CanDownload, CanListChildren, CanAddChildren bool }
}

// valid rejects incomplete metadata, so a missing field never grants access.
func (f poolMetadata) valid() bool {
	return googleReadID.MatchString(f.ID) && f.MimeType != "" && f.Trashed != nil && !*f.Trashed &&
		f.DriveID == "" && f.OwnedByMe != nil && len(f.Owners) == 1 && f.Owners[0].PermissionID != ""
}

func (f poolMetadata) file() PoolFile {
	p := PoolFile{
		ID: f.ID, Name: f.Name, MimeType: f.MimeType, Size: f.Size, ModifiedAt: f.ModifiedTime,
		Owner: f.Owners[0].identity(), Folder: f.MimeType == folderMime, OwnedByMe: *f.OwnedByMe, Shared: f.Shared,
		CanDownload: f.Capabilities.CanDownload, CanListChildren: f.Capabilities.CanListChildren,
		CanAddChildren: f.Capabilities.CanAddChildren,
	}
	if len(f.Parents) == 1 {
		p.ParentID = f.Parents[0]
	}
	return p
}

func (c *gdriveConnector) PoolInspect(ctx context.Context, folderID string) (PoolFolder, error) {
	client, err := c.poolClient(ctx)
	if err != nil {
		return PoolFolder{}, err
	}
	folder, err := c.poolFolder(ctx, client, folderID)
	if err != nil {
		return PoolFolder{}, poolError(ctx, err)
	}
	result := PoolFolder{PoolFile: folder}
	if folder.OwnedByMe {
		if result.InMyDrive, err = c.poolInMyDrive(ctx, client, folder); err != nil {
			return PoolFolder{}, poolError(ctx, err)
		}
	}
	if result.Account, result.Quota, err = c.poolAccount(ctx, client); err != nil {
		return PoolFolder{}, poolError(ctx, err)
	}
	return result, nil
}

func (c *gdriveConnector) PoolList(ctx context.Context, folderID, token string) (PoolPage, error) {
	client, err := c.poolClient(ctx)
	if err != nil {
		return PoolPage{}, err
	}
	// Prove access on every page: an empty listing must not hide a revoke.
	folder, err := c.poolFolder(ctx, client, folderID)
	if err != nil {
		return PoolPage{}, poolError(ctx, err)
	}
	if !folder.CanListChildren {
		return PoolPage{}, ErrDenied
	}
	page, err := c.poolFiles(ctx, client, driveQuote(folderID)+" in parents and mimeType != "+driveQuote(shortcutMime), "folder,name", token,
		func(f poolMetadata) bool {
			return slices.Equal(f.Parents, []string{folderID}) && f.MimeType != shortcutMime
		})
	page.Folder = folder
	if err != nil {
		return PoolPage{}, poolError(ctx, err)
	}
	return page, nil
}

// PoolDiscover lists folders this account shares or that were shared with it.
// Pages can be empty while Next is set.
func (c *gdriveConnector) PoolDiscover(ctx context.Context, token string) (PoolPage, error) {
	client, err := c.poolClient(ctx)
	if err != nil {
		return PoolPage{}, err
	}
	page, err := c.poolFiles(ctx, client, "mimeType = "+driveQuote(folderMime)+" and ('me' in owners or sharedWithMe)", "name", token,
		func(f poolMetadata) bool { return f.MimeType == folderMime })
	if err != nil {
		return PoolPage{}, poolError(ctx, err)
	}
	// Drive has no query term for "owned and shared".
	page.Items = slices.DeleteFunc(page.Items, func(f PoolFile) bool { return f.OwnedByMe && !f.Shared })
	return page, nil
}

func (c *gdriveConnector) poolClient(ctx context.Context) (*http.Client, error) {
	if c.rootFolder != "root" {
		return nil, ErrNotSupported
	}
	return c.client(ctx)
}

func (c *gdriveConnector) poolFolder(ctx context.Context, client *http.Client, id string) (PoolFile, error) {
	if !googleReadID.MatchString(id) || id == "root" {
		return PoolFile{}, ErrInvalidPath
	}
	var f poolMetadata
	// supportsAllDrives distinguishes a Shared Drive folder from a missing one.
	if err := c.categoryRead(ctx, client, "/files/"+url.PathEscape(id), url.Values{"fields": {poolFields}, "supportsAllDrives": {"true"}}, &f); err != nil {
		return PoolFile{}, err
	}
	switch {
	case f.DriveID != "" || f.MimeType == shortcutMime:
		return PoolFile{}, ErrNotSupported
	case f.Trashed != nil && *f.Trashed:
		return PoolFile{}, ErrMissing
	case !f.valid() || f.ID != id:
		return PoolFile{}, ErrPoolUnavailable
	case f.MimeType != folderMime:
		return PoolFile{}, ErrInvalidPath
	}
	return f.file(), nil
}

func (c *gdriveConnector) poolInMyDrive(ctx context.Context, client *http.Client, folder PoolFile) (bool, error) {
	var root struct{ ID string }
	if err := c.categoryRead(ctx, client, "/files/root", url.Values{"fields": {"id"}}, &root); err != nil {
		return false, err
	}
	if root.ID == "" {
		return false, ErrPoolUnavailable
	}
	// The My Drive root itself cannot be shared.
	if folder.ID == root.ID {
		return false, ErrInvalidPath
	}
	seen := map[string]bool{folder.ID: true}
	for id, depth := folder.ParentID, 0; id != "" && depth < 100; depth++ {
		if id == root.ID {
			return true, nil
		}
		if seen[id] {
			return false, nil
		}
		seen[id] = true
		parent, err := c.poolFolder(ctx, client, id)
		// An unreadable parent belongs to someone else. Account errors propagate.
		if err == ErrMissing || err == ErrDenied {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		id = parent.ParentID
	}
	return false, nil
}

func (c *gdriveConnector) poolFiles(ctx context.Context, client *http.Client, query, order, token string, keep func(poolMetadata) bool) (PoolPage, error) {
	q := url.Values{
		"q":        {query + " and trashed = false"},
		"fields":   {"nextPageToken,incompleteSearch,files(" + poolFields + ")"},
		"pageSize": {"100"},
		"orderBy":  {order},
	}
	if token != "" {
		q.Set("pageToken", token)
	}
	var result struct {
		Files            []poolMetadata
		NextPageToken    string
		IncompleteSearch bool
	}
	if err := c.categoryRead(ctx, client, "/files", q, &result); err != nil {
		return PoolPage{}, err
	}
	if token != "" && token == result.NextPageToken {
		return PoolPage{}, ErrCategoryCursor
	}
	page := PoolPage{Next: result.NextPageToken, Partial: result.IncompleteSearch}
	for _, f := range result.Files {
		if !f.valid() || !keep(f) {
			page.Partial = true
			continue
		}
		page.Items = append(page.Items, f.file())
	}
	return page, nil
}

func (c *gdriveConnector) poolAccount(ctx context.Context, client *http.Client) (PoolIdentity, PoolQuota, error) {
	var about struct {
		User         poolUser
		StorageQuota struct {
			Limit, Usage *int64 `json:",string"`
		}
	}
	if err := c.categoryRead(ctx, client, "/about", url.Values{"fields": {"user(permissionId,emailAddress,displayName),storageQuota(limit,usage)"}}, &about); err != nil {
		return PoolIdentity{}, PoolQuota{}, err
	}
	account := about.User.identity()
	if account.PermissionID == "" || account.Email == "" {
		return PoolIdentity{}, PoolQuota{}, ErrPoolUnavailable
	}
	personal, organization, err := poolPersonal(ctx, client, account.Email)
	if err != nil {
		return PoolIdentity{}, PoolQuota{}, err
	}
	quota := PoolQuota{Organization: organization}
	limit, usage := about.StorageQuota.Limit, about.StorageQuota.Usage
	if personal && limit != nil && usage != nil && *limit >= 0 && *usage >= 0 {
		quota = PoolQuota{Total: *limit, Usage: *usage, Free: max(*limit-*usage, 0), LimitKnown: true}
	}
	return account, quota, nil
}

// poolPersonal reports whether the Drive quota belongs to this user alone.
// Drive does not say when it returns an organization's pooled quota, but
// userinfo names the hosted domain of every Workspace user. Without that
// proof, as with an older grant lacking the email scope, both are false.
func poolPersonal(ctx context.Context, client *http.Client, email string) (personal, organization bool, err error) {
	domain := strings.ToLower(email[strings.LastIndex(email, "@")+1:])
	if domain == "gmail.com" || domain == "googlemail.com" {
		return true, false, nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://www.googleapis.com/oauth2/v2/userinfo", nil)
	if err != nil {
		return false, false, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return false, false, err
	}
	defer resp.Body.Close()
	var info struct{ Email, HD string }
	switch resp.StatusCode {
	case http.StatusOK:
	case http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound:
		return false, false, nil
	default:
		return false, false, ErrPoolUnavailable
	}
	if err = json.NewDecoder(resp.Body).Decode(&info); err != nil {
		return false, false, err
	}
	if !strings.EqualFold(info.Email, email) {
		return false, false, nil
	}
	return info.HD == "", info.HD != "", nil
}

// poolError keeps only known sentinels: transport, OAuth and provider errors
// can carry request URLs and response bodies.
func poolError(ctx context.Context, err error) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	for _, known := range []error{
		context.Canceled, context.DeadlineExceeded, ErrGoogleAccountDenied, ErrGoogleQuota, ErrCategoryCursor,
		ErrMissing, ErrDenied, ErrNotSupported, ErrInvalidPath,
	} {
		if errors.Is(err, known) {
			return known
		}
	}
	return ErrPoolUnavailable
}
