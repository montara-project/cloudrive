package connectors

import (
	"context"
	"net/http"
	"net/url"
	"strings"
	"unicode"

	"github.com/google/uuid"
)

func (c *gdriveConnector) GoogleAccess703(ctx context.Context, op string, r Access703Request, role string) (any, error) {
	if (op == "item" || op == "change") && role != "admin" && role != "owner" {
		return nil, ErrDenied
	}
	if len(r.Page) > 4096 {
		return nil, ErrInvalidPath
	}
	client, e := c.client(ctx)
	if e != nil {
		return nil, e
	}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	a := access703Client{ctx, c, client, role}
	if op == "drives" {
		return a.drives(r.Page)
	}
	if op == "change" {
		c.edit.Lock()
		defer c.edit.Unlock()
		if r.Action == "createDrive" {
			if c.rootFolder != "root" || role != "owner" || !valid703Name(r.Name) || r.Confirm != r.Name {
				return nil, ErrDenied
			}
			var d access703File
			err := a.call("POST", "drives", url.Values{"requestId": {uuid.NewString()}}, map[string]string{"name": r.Name}, &d)
			return d, err
		}
	}
	f, e := a.scope(r.ID)
	if e != nil {
		return nil, e
	}
	switch op {
	case "children":
		return a.children(f, r.Page)
	case "item":
		ps, err := a.permissions(f)
		return item703{access703File: f, Permissions: ps, OwnerRole: role == "owner", Restricted: c.rootFolder != "root", Unavailable: err != nil}, nil
	case "change":
		if r.Confirm == "" || r.Confirm != f.Name || r.Parent != strings.Join(f.Parents, ",") {
			return nil, ErrDenied
		}
		err := a.change(f, r)
		if err == nil {
			c.mu.Lock()
			clear(c.paths)
			c.mu.Unlock()
		}
		return map[string]bool{"changed": err == nil}, err
	}
	return nil, ErrInvalidPath
}
func valid703Name(name string) bool {
	return name != "" && name == strings.TrimSpace(name) && len(name) <= 255 && strings.IndexFunc(name, unicode.IsControl) < 0 && !strings.ContainsAny(name, "/\\") && name != "." && name != ".."
}
func (a access703Client) change(f access703File, r Access703Request) error {
	// My Drive file operations use the separate files API.
	switch r.Action {
	case "trash", "rename", "folder", "move":
		if !f.Incoming && f.Drive == "" {
			return ErrDenied
		}
	}
	if err := refuseBlob(r.Name); err != nil {
		return err
	}
	path := "files/" + f.ID
	q := url.Values{}
	switch r.Action {
	case "rename":
		if !valid703Name(r.Name) {
			return ErrInvalidPath
		}
		if f.driveRoot() {
			if !f.Caps.RenameDrive || a.role != "owner" {
				return ErrDenied
			}
			path = "drives/" + f.ID
		} else if !f.Caps.Rename {
			return ErrDenied
		}
		return a.call("PATCH", path, q, map[string]string{"name": r.Name}, nil)
	case "deleteDrive":
		if !f.driveRoot() || a.role != "owner" || !f.Caps.DeleteDrive {
			return ErrDenied
		}
		// Never pass allowItemDeletion. Check trash as well as visible files.
		var p access703Page
		err := a.call("GET", "files", url.Values{"corpora": {"drive"}, "driveId": {f.ID}, "includeItemsFromAllDrives": {"true"}, "pageSize": {"1"}, "fields": {"nextPageToken,incompleteSearch,files(id)"}}, nil, &p)
		if err != nil || p.Partial || len(p.Files) != 0 || p.Next != "" {
			return ErrDenied
		}
		return a.call("DELETE", "drives/"+f.ID, q, nil, nil)
	case "trash":
		if f.driveRoot() || !f.Caps.Trash || len(f.Parents) != 1 {
			return ErrDenied
		}
		if f.Type == folderMime && f.Drive == "" { // pools never write to shared drives
			if err := a.g.refuseBlobFolder(a.ctx, a.http, f.ID); err != nil {
				return err
			}
		}
		return a.call("PATCH", path, q, map[string]bool{"trashed": true}, nil)
	case "folder":
		if !valid703Name(r.Name) || f.Type != folderMime || !f.Caps.Add || !f.Caps.List {
			return ErrDenied
		}
		return a.call("POST", "files", q, map[string]any{"parents": []string{f.ID}, "name": r.Name, "mimeType": folderMime}, nil)
	case "move":
		if a.g.rootFolder != "root" || f.Drive == "" || f.driveRoot() || !f.Caps.Move || len(f.Parents) != 1 || r.Destination == f.ID || r.Destination == r.Parent {
			return ErrDenied
		}
		d, err := a.scope(r.Destination)
		if err != nil || d.Drive != f.Drive || d.Type != folderMime || !d.Caps.List || !d.Caps.Add {
			return ErrDenied
		}
		seen := map[string]bool{}
		for cur := d; cur.ID != f.Drive; {
			if seen[cur.ID] || len(seen) >= 100 || cur.Drive != f.Drive || cur.Type != folderMime || !cur.Caps.List {
				return ErrDenied
			}
			seen[cur.ID] = true
			if cur.ID == f.ID || len(cur.Parents) != 1 {
				return ErrDenied
			}
			cur, err = a.file(cur.Parents[0])
			if err != nil {
				return ErrDenied
			}
		}
		q.Set("addParents", d.ID)
		q.Set("removeParents", r.Parent)
		return a.call("PATCH", path, q, map[string]string{}, nil)
	default:
		return a.permissionChange(f, r)
	}
}
