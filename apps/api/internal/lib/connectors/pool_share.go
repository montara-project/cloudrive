package connectors

import (
	"context"
	"errors"
	"net/url"
	"strings"
)

var ErrPoolShareScope = errors.New("reconnect the folder owner with full Google Drive access")

type GooglePoolSharing interface {
	BalanceAccount(context.Context) (PoolIdentity, PoolQuota, error)
	PoolShare(context.Context, string, PoolIdentity) (string, error)
}

// PoolShare grants Editor access to a verified Google identity without notifying it.
func (c *gdriveConnector) PoolShare(ctx context.Context, folder string, target PoolIdentity) (string, error) {
	if !c.fullDrive {
		return "", ErrPoolShareScope
	}
	if !strings.Contains(target.Email, "@") {
		return "", ErrDenied
	}
	c.edit.Lock()
	defer c.edit.Unlock()
	access, err := c.BalanceAccess(ctx, folder, target.PermissionID)
	if err != nil {
		return "", err
	}
	if access.Role == "writer" || access.Role == "owner" {
		return target.PermissionID, nil
	}
	client, err := c.balanceClient(ctx)
	if err != nil {
		return "", err
	}
	method, path := "PATCH", "files/"+folder+"/permissions/"+target.PermissionID
	q := url.Values{"fields": {"id,role"}}
	body := map[string]string{"role": "writer"}
	if access.Role == "" {
		method, path = "POST", "files/"+folder+"/permissions"
		q.Set("sendNotificationEmail", "false")
		body["type"], body["emailAddress"] = "user", target.Email
	}
	var grant balancePermission
	if err := client.call(method, path, q, body, &grant); err != nil {
		if errors.Is(err, ErrCollision) {
			if now, e := c.BalanceAccess(ctx, folder, target.PermissionID); e == nil && (now.Role == "writer" || now.Role == "owner") {
				return target.PermissionID, nil
			}
		}
		return "", poolError(ctx, err)
	}
	if grant.ID != target.PermissionID || grant.Role != "writer" {
		return "", ErrDenied
	}
	return grant.ID, nil
}
