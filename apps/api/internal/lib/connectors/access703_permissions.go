package connectors

import (
	"net/mail"
	"net/url"
	"strings"
)

type permission703 struct {
	ID           string `json:"id"`
	Type         string `json:"type"`
	Role         string `json:"role"`
	DisplayName  string `json:"displayName,omitempty"`
	Email        string `json:"emailAddress,omitempty"`
	Domain       string `json:"domain,omitempty"`
	Pending      bool   `json:"pendingOwner,omitempty"`
	Deleted      bool   `json:"deleted,omitempty"`
	Discoverable bool   `json:"allowFileDiscovery,omitempty"`
	Details      []struct {
		Inherited *bool `json:"inherited"`
	} `json:"permissionDetails,omitempty"`
	Self   bool `json:"self,omitempty"`
	Direct bool `json:"direct,omitempty"`
}
type item703 struct {
	Restricted bool `json:"restricted,omitempty"`
	access703File
	Permissions []permission703 `json:"permissions"`
	OwnerRole   bool            `json:"ownerRole"`
	Unavailable bool            `json:"unavailable,omitempty"`
}

func (f access703File) driveRoot() bool { return f.Drive == f.ID && f.ID != "" }
func (f access703File) manage() bool {
	if f.driveRoot() {
		return f.Caps.Members
	}
	return f.Caps.Share
}

// My Drive may omit permissionDetails. In that case Google still enforces
// the file's sharing capability and the requested change. Shared drives
// need unambiguous evidence of a direct grant on this exact item.
func (p permission703) directOn(f access703File) bool {
	if len(p.Details) == 0 {
		return f.Drive == ""
	}
	for _, d := range p.Details {
		if d.Inherited == nil || *d.Inherited {
			return false
		}
	}
	return true
}

const permissionFields703 = "id,type,role,displayName,emailAddress,domain,pendingOwner,deleted,allowFileDiscovery,permissionDetails(inherited)"

func (a access703Client) permissions(f access703File) ([]permission703, error) {
	var me struct{ User struct{ PermissionID string } }
	if err := a.call("GET", "about", url.Values{"fields": {"user(permissionId)"}}, nil, &me); err != nil {
		return nil, err
	}
	self := me.User.PermissionID
	if !access703ID(self) {
		return nil, ErrDenied
	}
	path := "files/" + f.ID + "/permissions"
	if !f.manage() {
		// A prospective consumer owner may not yet have sharing rights.
		if f.Drive != "" || a.role != "owner" || f.Owner {
			return nil, ErrDenied
		}
		var p permission703
		if e := a.call("GET", path+"/"+self, url.Values{"fields": {permissionFields703}}, nil, &p); e != nil {
			return nil, e
		}
		if p.ID != self || !p.Pending || p.Deleted {
			return nil, ErrDenied
		}
		p.Self = true
		p.Direct = p.directOn(f)
		return []permission703{p}, nil
	}
	q := url.Values{"fields": {"nextPageToken,permissions(" + permissionFields703 + ")"}, "pageSize": {"100"}}
	out := []permission703{}
	seen := map[string]bool{}
	for range 100 {
		var res struct {
			Permissions   []permission703
			NextPageToken string
		}
		if err := a.call("GET", path, q, nil, &res); err != nil {
			return nil, err
		}
		for _, p := range res.Permissions {
			if p.ID == "" || seen[p.ID] {
				return nil, ErrDenied
			}
			seen[p.ID] = true
			p.Self = p.ID == self
			p.Direct = p.directOn(f)
			out = append(out, p)
		}
		if res.NextPageToken == "" {
			return out, nil
		}
		if res.NextPageToken == q.Get("pageToken") {
			return nil, ErrDenied
		}
		q.Set("pageToken", res.NextPageToken)
	}
	return nil, ErrDenied
}
func valid703Role(role string, drive, owner bool) bool {
	switch role {
	case "reader", "commenter", "writer":
		return true
	case "fileOrganizer":
		return drive
	case "organizer":
		return drive && owner
	}
	return false
}
func (a access703Client) permissionChange(f access703File, r Access703Request) error {
	owner := a.role == "owner"
	if !f.manage() && r.Action != "accept" {
		return ErrDenied
	}
	ps, err := a.permissions(f)
	if err != nil {
		return err
	}
	q := url.Values{}
	path := "files/" + f.ID + "/permissions"
	body := map[string]any{"role": r.Role}
	if r.Action == "invite" || r.Action == "link" {
		if !valid703Role(r.Role, f.driveRoot(), owner) {
			return ErrDenied
		}
		if r.Action == "invite" {
			addr, e := mail.ParseAddress(r.Email)
			if e != nil || addr.Address != r.Email || len(r.Email) > 254 {
				return ErrInvalidPath
			}
			body["type"] = "user"
			body["emailAddress"] = r.Email
			q.Set("sendNotificationEmail", "true")
		} else {
			if f.driveRoot() || !owner {
				return ErrDenied
			}
			body["type"] = "anyone"
			body["allowFileDiscovery"] = false
		}
		for _, p := range ps {
			if r.Action == "invite" && strings.EqualFold(p.Email, r.Email) || r.Action == "link" && p.Type == "anyone" {
				return ErrDenied
			}
		}
		return a.call("POST", path, q, body, nil)
	}
	if !access703ID(r.Permission) {
		return ErrInvalidPath
	}
	var p permission703
	for _, v := range ps {
		if v.ID == r.Permission {
			p = v
		}
	}
	if p.ID == "" || p.Deleted || p.Role != r.Previous || !valid703Role(p.Role, f.driveRoot(), owner) || !p.Direct || p.Email != r.Email {
		return ErrDenied
	}
	path += "/" + p.ID
	if r.Action == "accept" {
		if !owner || !p.Self || !p.Pending || p.Type != "user" || p.Role != "writer" || f.Drive != "" || f.Owner || a.g.rootFolder != "root" {
			return ErrDenied
		}
		body["role"] = "owner"
		q.Set("transferOwnership", "true")
		return a.call("PATCH", path, q, body, nil)
	}
	if p.Self || p.Type != "user" && p.Type != "anyone" && !(p.Type == "group" && f.driveRoot()) || p.Type == "anyone" && (!owner || f.driveRoot()) {
		return ErrDenied
	}
	switch r.Action {
	case "remove":
		if p.Pending && !owner {
			return ErrDenied
		}
		return a.call("DELETE", path, q, nil, nil)
	case "update":
		if !valid703Role(r.Role, f.driveRoot(), owner) || p.Pending {
			return ErrDenied
		}
	case "transfer", "offer", "cancel":
		if !owner || !f.Owner || f.Drive != "" || p.Type != "user" || p.Email == "" || a.g.rootFolder != "root" || p.Pending != (r.Action == "cancel") {
			return ErrDenied
		}
		if r.Action == "transfer" {
			body["role"] = "owner"
			q.Set("transferOwnership", "true")
		} else {
			body["role"] = "writer"
			body["pendingOwner"] = r.Action == "offer"
		}
	default:
		return ErrInvalidPath
	}
	return a.call("PATCH", path, q, body, nil)
}
