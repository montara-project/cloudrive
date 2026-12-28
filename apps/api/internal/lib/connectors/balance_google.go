package connectors

import (
	"context"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"
)

// GoogleBalanceSource reads files for rebalancing and hands over ownership.
// It never deletes, trashes or moves a file.
type GoogleBalanceSource interface {
	BalanceAccount(ctx context.Context) (PoolIdentity, PoolQuota, error)
	BalanceFile(ctx context.Context, id string) (BalanceFile, error)
	// BalanceFolder reports whether this account can add files to the folder.
	BalanceFolder(ctx context.Context, id string) (bool, error)
	// BalanceAccess reads another user's grant on a file. The owner calls it.
	BalanceAccess(ctx context.Context, id, permission string) (BalanceAccess, error)
	// BalanceOffer needs the exact grant that BalanceAccess returned.
	BalanceOffer(ctx context.Context, f BalanceFile, to PoolIdentity, access BalanceAccess, direct bool) error
	BalanceAccept(ctx context.Context, f BalanceFile, self string) error
	// BalanceWithdraw ends an offer and restores the earlier role.
	BalanceWithdraw(ctx context.Context, f BalanceFile, permission, role string) error
}

// BalanceFile is this account's live view. Owner is the only owner.
type BalanceFile struct {
	ID, Name, MimeType, MD5, ParentID, Owner string
	Size, Quota                              int64
	ModifiedAt                               time.Time
	OwnedByMe, Shared, Folder                bool
	CanCopy, CanTrash, CanShare              bool
}

// BalanceAccess has an empty Role when the user has no grant.
type BalanceAccess struct {
	Role    string
	Pending bool
}

type balancePermission struct {
	ID, Type, Role string
	PendingOwner   bool
	Deleted        bool
}

const balanceFields = "id,name,mimeType,parents,trashed,driveId,size,quotaBytesUsed,md5Checksum,modifiedTime,ownedByMe,shared,owners(permissionId),capabilities(canDownload,canCopy,canTrash,canShare)"

func (c *gdriveConnector) BalanceAccount(ctx context.Context) (PoolIdentity, PoolQuota, error) {
	client, err := c.poolClient(ctx)
	if err != nil {
		return PoolIdentity{}, PoolQuota{}, poolError(ctx, err)
	}
	id, quota, err := c.poolAccount(ctx, client)
	if err != nil {
		return PoolIdentity{}, PoolQuota{}, poolError(ctx, err)
	}
	return id, quota, nil
}

func (c *gdriveConnector) BalanceFile(ctx context.Context, id string) (BalanceFile, error) {
	if !access703ID(id) {
		return BalanceFile{}, ErrInvalidPath
	}
	client, err := c.poolClient(ctx)
	if err != nil {
		return BalanceFile{}, poolError(ctx, err)
	}
	var f struct {
		ID, Name, MimeType, DriveID, MD5Checksum string
		Parents                                  []string
		Trashed, OwnedByMe                       *bool
		Shared                                   bool
		Size, QuotaBytesUsed                     int64 `json:",string"`
		ModifiedTime                             time.Time
		Owners                                   []poolUser
		Capabilities                             struct{ CanDownload, CanCopy, CanTrash, CanShare bool }
	}
	err = c.categoryRead(ctx, client, "/files/"+id, url.Values{"fields": {balanceFields}, "supportsAllDrives": {"true"}}, &f)
	switch {
	case err != nil:
		return BalanceFile{}, poolError(ctx, err)
	case f.DriveID != "" || f.MimeType == shortcutMime:
		return BalanceFile{}, ErrNotSupported
	case f.Trashed != nil && *f.Trashed:
		return BalanceFile{}, ErrMissing
	// A missing field never grants anything.
	case f.ID != id || f.Name == "" || f.MimeType == "" || f.Trashed == nil || f.OwnedByMe == nil || len(f.Owners) != 1 || f.Owners[0].PermissionID == "":
		return BalanceFile{}, ErrPoolUnavailable
	}
	out := BalanceFile{ID: id, Name: f.Name, MimeType: f.MimeType, MD5: f.MD5Checksum, Owner: f.Owners[0].PermissionID,
		Size: f.Size, Quota: f.QuotaBytesUsed, ModifiedAt: f.ModifiedTime, OwnedByMe: *f.OwnedByMe, Shared: f.Shared, Folder: f.MimeType == folderMime,
		CanCopy: f.Capabilities.CanDownload && f.Capabilities.CanCopy, CanTrash: f.Capabilities.CanTrash, CanShare: f.Capabilities.CanShare}
	if len(f.Parents) == 1 {
		out.ParentID = f.Parents[0]
	}
	return out, nil
}

func (c *gdriveConnector) BalanceFolder(ctx context.Context, id string) (bool, error) {
	client, err := c.poolClient(ctx)
	if err != nil {
		return false, poolError(ctx, err)
	}
	f, err := c.poolFolder(ctx, client, id)
	if err != nil {
		return false, poolError(ctx, err)
	}
	return f.CanAddChildren && f.CanListChildren, nil
}

func (c *gdriveConnector) balanceClient(ctx context.Context) (access703Client, error) {
	client, err := c.poolClient(ctx)
	if err != nil {
		return access703Client{}, poolError(ctx, err)
	}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return access703Client{ctx: ctx, g: c, http: client}, nil
}

// A user's permission ID on a file is the user's own permission ID.
func (c *gdriveConnector) BalanceAccess(ctx context.Context, id, permission string) (BalanceAccess, error) {
	if !access703ID(id) || !access703ID(permission) {
		return BalanceAccess{}, ErrInvalidPath
	}
	a, err := c.balanceClient(ctx)
	if err != nil {
		return BalanceAccess{}, err
	}
	var p balancePermission
	err = a.call("GET", "files/"+id+"/permissions/"+permission, url.Values{"fields": {"id,type,role,pendingOwner,deleted"}}, nil, &p)
	if err == ErrMissing {
		return BalanceAccess{}, nil
	}
	if err != nil {
		return BalanceAccess{}, poolError(ctx, err)
	}
	if p.ID != permission || p.Type != "user" || p.Deleted || !slices.Contains([]string{"owner", "writer", "commenter", "reader"}, p.Role) {
		return BalanceAccess{}, ErrDenied
	}
	return BalanceAccess{Role: p.Role, Pending: p.PendingOwner}, nil
}

func (c *gdriveConnector) BalanceOffer(ctx context.Context, f BalanceFile, to PoolIdentity, access BalanceAccess, direct bool) error {
	if IsVirtualBlob(f.Name) || !f.OwnedByMe || !f.CanShare || access.Pending || access.Role == "owner" || !access703ID(to.PermissionID) || !strings.Contains(to.Email, "@") {
		return ErrDenied
	}
	body, q := map[string]any{"role": "writer", "pendingOwner": true}, url.Values{}
	if direct {
		body = map[string]any{"role": "owner"}
		q.Set("transferOwnership", "true")
	}
	method, path := "PATCH", "files/"+f.ID+"/permissions/"+to.PermissionID
	if access.Role == "" {
		method, path = "POST", "files/"+f.ID+"/permissions"
		body["type"], body["emailAddress"] = "user", to.Email
	}
	return c.balanceWrite(ctx, method, path, q, body)
}

func (c *gdriveConnector) BalanceAccept(ctx context.Context, f BalanceFile, self string) error {
	if IsVirtualBlob(f.Name) || f.OwnedByMe || !access703ID(self) {
		return ErrDenied
	}
	return c.balanceWrite(ctx, "PATCH", "files/"+f.ID+"/permissions/"+self, url.Values{"transferOwnership": {"true"}}, map[string]any{"role": "owner"})
}

func (c *gdriveConnector) BalanceWithdraw(ctx context.Context, f BalanceFile, permission, role string) error {
	if !f.OwnedByMe || !access703ID(permission) {
		return ErrDenied
	}
	path := "files/" + f.ID + "/permissions/" + permission
	switch role {
	case "":
		// The offer created this grant.
		return c.balanceWrite(ctx, "DELETE", path, url.Values{}, nil)
	case "reader", "commenter", "writer":
		return c.balanceWrite(ctx, "PATCH", path, url.Values{}, map[string]any{"role": role, "pendingOwner": false})
	}
	return ErrDenied
}

func (c *gdriveConnector) balanceWrite(ctx context.Context, method, path string, q url.Values, body map[string]any) error {
	a, err := c.balanceClient(ctx)
	if err != nil {
		return err
	}
	c.edit.Lock()
	defer c.edit.Unlock()
	var in any
	if body != nil {
		in = body
	}
	return poolWriteError(ctx, a.call(method, path, q, in, nil))
}

// poolError maps nil to ErrPoolUnavailable, so success returns first.
func poolWriteError(ctx context.Context, err error) error {
	if err == nil {
		return nil
	}
	return poolError(ctx, err)
}
