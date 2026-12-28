package connectors

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
)

// Access703 is deliberately separate from the path-based DriveEditor.
type Access703 interface {
	GoogleAccess703(context.Context, string, Access703Request, string) (any, error)
}
type Access703Request struct {
	ID, Action, Name, Email, Role, Permission, Previous, Confirm, Page, Parent, Destination string
}
type access703Caps struct {
	Share       bool `json:"canShare"`
	Add         bool `json:"canAddChildren"`
	List        bool `json:"canListChildren"`
	Rename      bool `json:"canRename"`
	Trash       bool `json:"canTrash"`
	Move        bool `json:"canMoveItemWithinDrive"`
	Members     bool `json:"canManageMembers"`
	RenameDrive bool `json:"canRenameDrive"`
	DeleteDrive bool `json:"canDeleteDrive"`
}
type access703File struct {
	Incoming bool          `json:"incoming,omitempty"`
	ID       string        `json:"id"`
	Name     string        `json:"name"`
	Type     string        `json:"mimeType"`
	Drive    string        `json:"driveId,omitempty"`
	Parents  []string      `json:"parents,omitempty"`
	Shared   string        `json:"sharedWithMeTime,omitempty"`
	Owner    bool          `json:"ownedByMe"`
	Trashed  *bool         `json:"trashed,omitempty"`
	Link     string        `json:"webViewLink,omitempty"`
	Caps     access703Caps `json:"capabilities"`
}
type access703Page struct {
	Drives  []access703File `json:"drives,omitempty"`
	Files   []access703File `json:"files,omitempty"`
	Next    string          `json:"nextPageToken,omitempty"`
	Partial bool            `json:"incompleteSearch,omitempty"`
}
type access703Client struct {
	ctx  context.Context
	g    *gdriveConnector
	http *http.Client
	role string
}

func (a access703Client) call(method, path string, q url.Values, body, out any) error {
	var src io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return err
		}
		src = bytes.NewReader(b)
	}
	if strings.HasPrefix(path, "files") {
		q.Set("supportsAllDrives", "true")
	}
	req, err := http.NewRequestWithContext(a.ctx, method, driveAPI+"/"+path+"?"+q.Encode(), src)
	if err != nil {
		return ErrInvalidPath
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := a.http.Do(req)
	if err != nil {
		return ErrNotSupported
	}
	defer res.Body.Close()
	if res.StatusCode >= 300 {
		if res.StatusCode == 400 {
			return ErrNotSupported
		}
		return a.g.driveError(res, "access")
	}
	if out == nil {
		return nil
	}
	return json.NewDecoder(io.LimitReader(res.Body, 4<<20)).Decode(out)
}
func access703ID(id string) bool { return id != "root" && googleReadID.MatchString(id) }
func (a access703Client) drives(page string) (access703Page, error) {
	var p access703Page
	if a.g.rootFolder != "root" {
		return p, ErrDenied
	}
	q := url.Values{"fields": {"nextPageToken,drives(id,name)"}, "pageSize": {"100"}}
	if page != "" {
		q.Set("pageToken", page)
	}
	if err := a.call("GET", "drives", q, nil, &p); err != nil {
		return p, err
	}
	if page != "" && page == p.Next {
		return p, ErrInvalidPath
	}
	for _, d := range p.Drives {
		if !access703ID(d.ID) {
			return p, ErrDenied
		}
	}
	return p, nil
}

// A drive ID in file metadata alone does not imply membership. Never use
// domain administrator access, even for Cloudrive owners.
func (a access703Client) member(id string) error {
	page := ""
	for range 100 {
		p, err := a.drives(page)
		if err != nil {
			return err
		}
		for _, d := range p.Drives {
			if d.ID == id {
				return nil
			}
		}
		page = p.Next
		if page == "" {
			break
		}
	}
	return ErrDenied
}

const access703Fields = "id,name,mimeType,driveId,parents,sharedWithMeTime,ownedByMe,trashed,webViewLink,capabilities(canShare,canAddChildren,canListChildren,canRename,canTrash,canMoveItemWithinDrive)"

func (a access703Client) file(id string) (access703File, error) {
	var f access703File
	if !access703ID(id) {
		return f, ErrInvalidPath
	}
	if err := a.call("GET", "files/"+id, url.Values{"fields": {access703Fields}}, nil, &f); err != nil {
		return f, err
	}
	if f.ID != id || f.Trashed == nil || *f.Trashed || f.Type == "" || len(f.Parents) > 1 {
		return f, ErrDenied
	}
	return f, refuseBlob(f.Name)
}
func (a access703Client) scope(id string) (access703File, error) {
	f, err := a.file(id)
	if err != nil {
		return f, err
	}
	root, err := a.g.metadataRoot(a.ctx, a.http)
	if err != nil {
		return f, err
	}
	if !access703ID(root) || id == root {
		return f, ErrDenied
	}
	if a.g.rootFolder != "root" {
		r, e := a.file(root)
		if e != nil || r.Type != folderMime || !r.Caps.List || r.Drive != f.Drive {
			return f, ErrDenied
		}
	} else if f.Drive != "" {
		if !access703ID(f.Drive) {
			return f, ErrDenied
		}
		if f.Drive == id {
			if f.Type != folderMime || len(f.Parents) != 0 {
				return f, ErrDenied
			}
			if e := a.member(id); e != nil {
				return f, e
			}
			var d access703File
			if e := a.call("GET", "drives/"+id, url.Values{"fields": {"id,name,capabilities(canManageMembers,canRenameDrive,canDeleteDrive)"}}, nil, &d); e != nil {
				return f, e
			}
			if d.ID != id {
				return f, ErrDenied
			}
			f.Name = d.Name
			f.Caps.Members = d.Caps.Members
			f.Caps.RenameDrive = d.Caps.RenameDrive
			f.Caps.DeleteDrive = d.Caps.DeleteDrive
			return f, nil
		}
		root = f.Drive
	}
	seen := map[string]bool{}
	for curr := f; len(seen) < 100 && !seen[curr.ID]; {
		seen[curr.ID] = true
		if a.g.rootFolder == "root" && curr.Shared != "" {
			f.Incoming = true
			return f, nil
		}
		if len(curr.Parents) != 1 {
			break
		}
		if curr.Parents[0] == root {
			if a.g.rootFolder == "root" && f.Drive != "" {
				return f, a.member(root)
			}
			return f, nil
		}
		parent, e := a.file(curr.Parents[0])
		if e != nil || parent.Type != folderMime || !parent.Caps.List || parent.Drive != f.Drive {
			break
		}
		curr = parent
	}
	return f, ErrDenied
}
func (a access703Client) children(f access703File, page string) (access703Page, error) {
	var p access703Page
	if f.Type != folderMime || !f.Caps.List {
		return p, ErrDenied
	}
	q := url.Values{"fields": {"nextPageToken,incompleteSearch,files(id,name,mimeType,parents,driveId,trashed)"}, "q": {driveQuote(f.ID) + " in parents and trashed = false"}, "includeItemsFromAllDrives": {"true"}, "pageSize": {"100"}}
	if f.Drive != "" {
		q.Set("corpora", "drive")
		q.Set("driveId", f.Drive)
	}
	if page != "" {
		q.Set("pageToken", page)
	}
	if err := a.call("GET", "files", q, nil, &p); err != nil {
		return p, err
	}
	if page != "" && p.Next == page {
		return p, ErrInvalidPath
	}
	for _, c := range p.Files {
		if !access703ID(c.ID) || c.ID == f.ID || len(c.Parents) != 1 || c.Parents[0] != f.ID || c.Drive != f.Drive || c.Trashed == nil || *c.Trashed {
			return p, ErrDenied
		}
	}
	p.Files = slices.DeleteFunc(p.Files, func(f access703File) bool { return IsVirtualBlob(f.Name) })
	return p, nil
}
