package connectors

import (
	"context"
	"net/http"
	"net/url"
	"regexp"
	"strings"
)

const shortcutMime = "application/vnd.google-apps.shortcut"
const readFields = "id,name,mimeType,parents,trashed,driveId,size,modifiedTime,sharedWithMeTime,resourceKey,shortcutDetails(targetId,targetMimeType,targetResourceKey),capabilities(canListChildren,canDownload)"

var googleReadID = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,256}$`)

// Resource keys are obtained from Google only. Keep them on this request's
// client, including for range reads, never on redirects to other origins.
type keyedTransport struct {
	base http.RoundTripper
	keys map[string]string
}

func (t *keyedTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	if strings.HasPrefix(req.URL.String(), driveAPI+"/files/") && !strings.HasSuffix(req.URL.Path, "/export") {
		req = req.Clone(req.Context())
		q := req.URL.Query()
		q.Set("supportsAllDrives", "true")
		req.URL.RawQuery = q.Encode()
	}
	if strings.HasPrefix(req.URL.String(), driveAPI+"/files") && len(t.keys) > 0 {
		pairs := make([]string, 0, len(t.keys))
		for id, key := range t.keys {
			pairs = append(pairs, id+"/"+key)
		}
		req = req.Clone(req.Context())
		req.Header.Set("X-Goog-Drive-Resource-Keys", strings.Join(pairs, ","))
	}
	return t.base.RoundTrip(req)
}

// Re-prove membership on every request. Only a real root descendant, a
// Google-confirmed incoming share or a shared drive item can start a trail. Subsequent IDs must be
// direct children. Shortcut destinations come exclusively from Google.
func (c *gdriveConnector) walkReadPath(ctx context.Context, client *http.Client, trail string) (driveFile, []string, error) {
	var empty driveFile
	ids := strings.Split(trail, ".")
	if len(ids) > 50 || len(trail) > 3000 {
		return empty, nil, ErrInvalidPath
	}
	for _, id := range ids {
		if !googleReadID.MatchString(id) || id == "root" {
			return empty, nil, ErrInvalidPath
		}
	}
	tr := &keyedTransport{client.Transport, map[string]string{}}
	client.Transport = tr
	get := func(id string) (driveFile, error) {
		if !googleReadID.MatchString(id) {
			return empty, ErrMissing
		}
		var f struct {
			driveFile
			Deleted *bool `json:"trashed"`
		}
		err := c.readMetadata(ctx, client, id, url.Values{"fields": {readFields}, "supportsAllDrives": {"true"}}, &f)
		if err != nil {
			return empty, err
		}
		if f.ID != id || f.Deleted == nil || *f.Deleted || f.MimeType == "" {
			return empty, ErrMissing
		}
		if err = refuseBlob(f.Name); err != nil {
			return empty, err
		}
		if f.ResourceKey != "" {
			tr.keys[id] = f.ResourceKey
		}
		return f.driveFile, nil
	}
	root, err := c.metadataRoot(ctx, client)
	if err != nil {
		return empty, nil, err
	}
	if c.rootFolder != "root" {
		configured, e := get(root)
		if e != nil {
			return empty, nil, e
		}
		if configured.MimeType != folderMime || configured.Capabilities.CanListChildren != nil && !*configured.Capabilities.CanListChildren {
			return empty, nil, ErrDenied
		}
	}
	inScope := func(f driveFile) bool {
		seen := map[string]bool{}
		for len(seen) < 100 && !seen[f.ID] && f.ID != root {
			seen[f.ID] = true
			if len(f.Parents) > 1 {
				return false
			}
			if c.rootFolder == "root" && (f.SharedWithMeTime != "" || f.DriveID != "") {
				return true
			}
			if len(f.Parents) != 1 {
				return false
			}
			if f.Parents[0] == root {
				return true
			}
			parent, e := get(f.Parents[0])
			if e != nil || parent.MimeType != folderMime || parent.Capabilities.CanListChildren != nil && !*parent.Capabilities.CanListChildren {
				return false
			}
			f = parent
		}
		return false
	}
	var current driveFile
	var names []string
	seen := map[string]bool{root: true}
	for i, id := range ids {
		if seen[id] {
			return empty, nil, ErrInvalidPath
		}
		seen[id] = true
		f, e := get(id)
		if e != nil {
			return empty, nil, e
		}
		if i == 0 {
			if !inScope(f) {
				return empty, nil, ErrDenied
			}
		} else if len(f.Parents) != 1 || f.Parents[0] != current.ID {
			return empty, nil, ErrDenied
		}
		names = append(names, f.Name)
		if f.MimeType == shortcutMime {
			d := f.ShortcutDetails
			if seen[d.TargetID] || d.TargetID == "root" {
				return empty, nil, ErrInvalidPath
			}
			seen[d.TargetID] = true
			if d.TargetResourceKey != "" {
				tr.keys[d.TargetID] = d.TargetResourceKey
			}
			f, e = get(d.TargetID)
			if e != nil {
				return empty, nil, e
			}
			// A shortcut and its resource key prove reachability at Google,
			// but cannot grant members more access than a direct read.
			if f.MimeType == shortcutMime || !inScope(f) {
				return empty, nil, ErrDenied
			}
		}
		if f.MimeType == folderMime {
			if f.Capabilities.CanListChildren != nil && !*f.Capabilities.CanListChildren {
				return empty, nil, ErrDenied
			}
		} else if i != len(ids)-1 {
			return empty, nil, ErrInvalidPath
		}
		current = f
	}
	return current, names, nil
}

func (c *gdriveConnector) browse(ctx context.Context, trail, token string) (MetadataPage, error) {
	var page MetadataPage
	client, err := c.client(ctx)
	if err != nil {
		return page, err
	}
	f, names, err := c.walkReadPath(ctx, client, trail)
	if err != nil {
		return page, err
	}
	page.Breadcrumbs = names
	if f.MimeType != folderMime {
		if f.Capabilities.CanDownload != nil && !*f.Capabilities.CanDownload {
			return MetadataPage{}, ErrDenied
		}
		page.File = true
		page.Items = []MetadataItem{f.metadataItem("", false)}
		return page, nil
	}
	p := url.Values{
		"q":                         {driveQuote(f.ID) + " in parents and trashed = false"},
		"fields":                    {"nextPageToken,incompleteSearch,files(id,name,parents,mimeType,size,modifiedTime,shortcutDetails(targetId,targetMimeType))"},
		"pageSize":                  {"100"},
		"supportsAllDrives":         {"true"},
		"includeItemsFromAllDrives": {"true"},
	}
	if token != "" {
		p.Set("pageToken", token)
	}
	var result struct {
		Files            []driveFile
		NextPageToken    string
		IncompleteSearch bool
	}
	if err = c.readMetadata(ctx, client, "", p, &result); err != nil {
		return MetadataPage{}, err
	}
	if token != "" && token == result.NextPageToken {
		return MetadataPage{}, ErrInvalidPath
	}
	page.Next = result.NextPageToken
	page.Partial = result.IncompleteSearch
	for _, child := range result.Files {
		if googleReadID.MatchString(child.ID) && len(child.Parents) == 1 && child.Parents[0] == f.ID {
			page.Items = append(page.Items, child.metadataItem("", false))
		} else {
			page.Partial = true
		}
	}
	return page, nil
}
