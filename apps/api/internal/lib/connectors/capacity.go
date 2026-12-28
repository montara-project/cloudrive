package connectors

import (
	"context"
	"net/url"
)

// GoogleCapacity is one account's storage as Google reports it now. Nil means
// that Google did not report the value for this user alone.
type GoogleCapacity struct {
	Identity     string // stable permission ID of the Google user
	Kind         string // personal, organization, unlimited or unverified
	Total        *int64
	Used         int64
	Drive, Trash *int64 // Drive includes Trash
}

// CapacitySource only reads the account's storage totals.
type CapacitySource interface {
	Capacity(ctx context.Context) (GoogleCapacity, error)
}

func (c *gdriveConnector) Capacity(ctx context.Context) (GoogleCapacity, error) {
	client, err := c.client(ctx)
	if err != nil {
		return GoogleCapacity{}, poolError(ctx, err)
	}
	var about struct {
		User         poolUser
		StorageQuota struct {
			Limit, Usage, UsageInDrive, UsageInDriveTrash *int64 `json:",string"`
		}
	}
	if err = c.categoryRead(ctx, client, "/about", url.Values{"fields": {"user(permissionId,emailAddress,displayName),storageQuota(limit,usage,usageInDrive,usageInDriveTrash)"}}, &about); err != nil {
		return GoogleCapacity{}, poolError(ctx, err)
	}
	user, q := about.User.identity(), about.StorageQuota
	if user.PermissionID == "" || user.Email == "" || q.Usage == nil || *q.Usage < 0 || q.Limit != nil && *q.Limit < 0 {
		return GoogleCapacity{}, ErrPoolUnavailable
	}
	personal, organization, err := poolPersonal(ctx, client, user.Email)
	if err != nil {
		return GoogleCapacity{}, poolError(ctx, err)
	}
	out := GoogleCapacity{Identity: user.PermissionID, Kind: "unverified", Used: *q.Usage}
	switch {
	case organization:
		out.Kind = "organization"
	case personal && q.Limit == nil:
		out.Kind = "unlimited"
	case personal:
		out.Kind, out.Total = "personal", q.Limit
	}
	if q.UsageInDrive != nil && *q.UsageInDrive >= 0 {
		out.Drive = q.UsageInDrive
	}
	if q.UsageInDriveTrash != nil && *q.UsageInDriveTrash >= 0 {
		out.Trash = q.UsageInDriveTrash
	}
	return out, nil
}
