package connectors

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"unicode"
)

type Files701 interface {
	Children701(context.Context, json.RawMessage, string, string, string) (MetadataPage, error)
	Change701(context.Context, json.RawMessage, File701Change) error
}

type File701Change struct {
	Action      string `json:"action"`
	ID          string `json:"id"`
	Key         string `json:"key"`
	Parent      string `json:"parent_id"`
	Name        string `json:"name"`
	Destination string `json:"destination"`
	Folder      string `json:"folder_id"`
	Confirm     string `json:"confirm"`
}

func file701Name(s string) bool {
	return strings.TrimSpace(s) != "" && s != "." && s != ".." && !strings.ContainsAny(s, "/\\") && strings.IndexFunc(s, unicode.IsControl) < 0
}

type file701 struct {
	ID, Name, MimeType, DriveID string
	Parents                     []string
	Trashed                     *bool
	OwnedByMe                   bool
	ShortcutDetails             struct{ TargetID string }
	Capabilities                struct {
		CanRename, CanTrash, CanUntrash, CanCopy, CanDelete, CanMoveItemWithinDrive, CanAddChildren, CanListChildren bool
	}
}

const fields701 = "id,name,mimeType,driveId,parents,trashed,ownedByMe,shortcutDetails(targetId),capabilities(canRename,canTrash,canUntrash,canCopy,canDelete,canMoveItemWithinDrive,canAddChildren,canListChildren)"

type files701Session struct {
	*gdriveConnector
	ctx    context.Context
	client *http.Client
	root   file701
}

func (c *gdriveConnector) files701(ctx context.Context, settings json.RawMessage) (*files701Session, error) {
	root, err := googleRoot(settings)
	if err != nil {
		return nil, err
	}
	client, err := c.client(ctx)
	if err != nil {
		return nil, err
	}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	s := &files701Session{gdriveConnector: c, ctx: ctx, client: client}
	s.root, err = s.get(root, false)
	if err != nil {
		return nil, err
	}
	if s.root.MimeType != folderMime {
		return nil, ErrMissing
	}
	return s, nil
}

func (s *files701Session) get(id string, trash bool) (file701, error) {
	var f file701
	if !googleReadID.MatchString(id) {
		return f, ErrInvalidPath
	}
	if err := s.readMetadata(s.ctx, s.client, id, url.Values{"fields": {fields701}}, &f); err != nil {
		return f, err
	}
	if !googleReadID.MatchString(f.ID) || id != "root" && f.ID != id || f.DriveID != "" || f.MimeType == "" || f.Trashed == nil || *f.Trashed != trash {
		return f, ErrMissing
	}
	return f, nil
}

// Walk upwards by identity. Names are only a stale-selection check.
func (s *files701Session) path(id string, trash bool) (file701, string, []string, error) {
	f, err := s.get(id, trash)
	if err != nil {
		return f, "", nil, err
	}
	var names, ids []string
	for cur := f; cur.ID != s.root.ID; {
		if len(ids) >= 100 || slices.Contains(ids, cur.ID) || len(cur.Parents) != 1 || !file701Name(cur.Name) {
			return f, "", nil, ErrMissing
		}
		names = append(names, cur.Name)
		ids = append(ids, cur.ID)
		parent := cur.Parents[0]
		if parent == s.root.ID {
			break
		}
		cur, err = s.get(parent, false)
		if err != nil {
			return f, "", nil, err
		}
		if cur.MimeType != folderMime || !cur.Capabilities.CanListChildren {
			return f, "", nil, ErrDenied
		}
	}
	if !s.root.Capabilities.CanListChildren {
		return f, "", nil, ErrDenied
	}
	slices.Reverse(names)
	slices.Reverse(ids)
	return f, strings.Join(names, "/"), ids, nil
}

func (s *files701Session) folder(id, key string) (file701, []string, error) {
	if id == "" {
		if key == "" {
			return s.root, nil, nil
		}
		fresh := gdriveConnector{rootFolder: s.root.ID, paths: map[string]driveFile{}}
		f, ok, err := fresh.resolve(s.ctx, s.client, key)
		if err != nil {
			return file701{}, nil, err
		}
		if !ok {
			return file701{}, nil, ErrMissing
		}
		id = f.ID
	}
	folder, actual, ids, err := s.path(id, false)
	if err != nil {
		return folder, nil, err
	}
	if actual != key || folder.MimeType != folderMime {
		return folder, nil, ErrMissing
	}
	return folder, ids, nil
}

func (s *files701Session) children(parent, token string) (MetadataPage, error) {
	params := url.Values{"q": {driveQuote(parent) + " in parents and trashed = false"}, "pageSize": {"100"}, "fields": {"nextPageToken,incompleteSearch,files(id,name,mimeType,parents,trashed,size,modifiedTime,starred,shortcutDetails(targetMimeType))"}}
	if token != "" {
		params.Set("pageToken", token)
	}
	var result struct {
		Files            []driveFile
		NextPageToken    string
		IncompleteSearch bool
	}
	if err := s.readMetadata(s.ctx, s.client, "", params, &result); err != nil {
		return MetadataPage{}, err
	}
	page := MetadataPage{Next: result.NextPageToken, Partial: result.IncompleteSearch}
	if token != "" && page.Next == token {
		return page, ErrInvalidPath
	}
	for _, f := range result.Files {
		if IsVirtualBlob(f.Name) {
			continue
		}
		if len(f.Parents) != 1 || f.Parents[0] != parent || f.Trashed || !googleReadID.MatchString(f.ID) || !file701Name(f.Name) || f.MimeType == "" {
			page.Partial = true
			continue
		}
		page.Items = append(page.Items, f.metadataItem("", true))
	}
	return page, nil
}

func (c *gdriveConnector) Children701(ctx context.Context, settings json.RawMessage, id, key, token string) (MetadataPage, error) {
	s, err := c.files701(ctx, settings)
	if err != nil {
		return MetadataPage{}, err
	}
	folder, ids, err := s.folder(id, key)
	if err != nil {
		return MetadataPage{}, err
	}
	if !folder.Capabilities.CanListChildren {
		return MetadataPage{}, ErrDenied
	}
	page, err := s.children(folder.ID, token)
	page.Breadcrumbs = ids
	return page, err
}
