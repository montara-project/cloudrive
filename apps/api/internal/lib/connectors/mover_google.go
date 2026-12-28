package connectors

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	moverTagName      = "cloudrive_transfer"
	moverGoogleFields = "id,name,mimeType,driveId,parents,trashed,ownedByMe,shared,size,md5Checksum,headRevisionId,modifiedTime,appProperties,capabilities(canDownload,canCopy,canTrash,canAddChildren,canListChildren)"
)

type moverGoogle struct{ g *gdriveConnector }

type moverGoogleFile struct {
	ID, Name, MimeType, DriveID string
	MD5Checksum, HeadRevisionID string
	Parents                     []string
	Trashed                     *bool
	OwnedByMe, Shared           bool
	Size                        int64 `json:"size,string"`
	ModifiedTime                time.Time
	AppProperties               map[string]string
	Capabilities                struct{ CanDownload, CanCopy, CanTrash, CanAddChildren, CanListChildren bool }
}

func (f moverGoogleFile) stat(key string) moverStat {
	n := moverStat{MoverNode: MoverNode{Ref: MoverRef{ID: f.ID, Key: key}, Name: f.Name, Folder: f.MimeType == folderMime, Size: -1, ModifiedAt: f.ModifiedTime, Shared: f.Shared}}
	n.trashed = f.Trashed == nil || *f.Trashed
	n.put.ContentType = f.MimeType
	if len(f.Parents) == 1 {
		n.parent = f.Parents[0]
	}
	n.Version = moverVersion(f.ID, n.parent, f.Name, f.HeadRevisionID, f.MD5Checksum)
	switch {
	case !moverName(f.Name):
		n.Unsupported = "bad_name"
	case f.DriveID != "" || len(f.Parents) > 1:
		n.Unsupported = "denied"
	case n.Folder && !f.Capabilities.CanListChildren:
		n.Unsupported = "denied"
	case f.MimeType == "application/vnd.google-apps.shortcut":
		n.Unsupported = "shortcut"
	case !n.Folder && strings.HasPrefix(f.MimeType, "application/vnd.google-apps."):
		n.Unsupported = "native_file"
	case !n.Folder && (!f.Capabilities.CanDownload || !f.Capabilities.CanCopy || f.MD5Checksum == "" || f.HeadRevisionID == ""):
		n.Unsupported = "not_downloadable"
	}
	if !n.Folder && n.Unsupported == "" {
		n.Size, n.md5, n.Checksum = f.Size, f.MD5Checksum, "md5:"+f.MD5Checksum
	}
	switch {
	case !f.OwnedByMe:
		n.MoveBlocked = "not_owned"
	case !f.Capabilities.CanTrash:
		n.MoveBlocked = "denied"
	case f.Shared:
		n.MoveBlocked = "shared"
	}
	return n
}

func (m moverGoogle) client(ctx context.Context) (*http.Client, error) {
	client, err := m.g.client(ctx)
	if err == nil { // the bearer token must not follow a redirect
		client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	}
	return client, err
}

func (m moverGoogle) get(ctx context.Context, id string) (f moverGoogleFile, err error) {
	if !googleReadID.MatchString(id) {
		return f, ErrInvalidPath
	}
	client, err := m.client(ctx)
	if err != nil {
		return f, err
	}
	if err = m.g.readMetadata(ctx, client, id, url.Values{"fields": {moverGoogleFields}}, &f); err == nil && (f.ID == "" || id != "root" && f.ID != id) {
		err = ErrMissing
	}
	return f, err
}

// stat proves by parent IDs that the item is below the configured root.
func (m moverGoogle) stat(ctx context.Context, ref MoverRef) (moverStat, error) {
	settings, _ := json.Marshal(map[string]string{"root_folder_id": m.g.rootFolder})
	s, err := m.g.files701(ctx, settings)
	if err != nil {
		return moverStat{}, err
	}
	if ref == (MoverRef{}) || ref.ID == s.root.ID {
		f, err := m.get(ctx, s.root.ID)
		if err != nil {
			return moverStat{}, err
		}
		n := f.stat("")
		n.parent, n.Ref, n.MoveBlocked = "", MoverRef{ID: f.ID}, "denied"
		if n.trashed || !n.Folder {
			return n, ErrMissing
		}
		return n, nil
	}
	if ref.ID == "" {
		f, err := m.g.transferResolve(ctx, ref.Key, "")
		if err != nil {
			return moverStat{}, err
		}
		ref.ID = f.ID
	}
	f, err := m.get(ctx, ref.ID)
	if err != nil {
		return moverStat{}, err
	}
	_, key, _, err := s.path(ref.ID, f.Trashed != nil && *f.Trashed)
	if err != nil {
		return moverStat{}, err
	}
	return f.stat(key), nil
}

func (m moverGoogle) query(ctx context.Context, q, cursor, size string) (files []moverGoogleFile, next string, err error) {
	client, err := m.client(ctx)
	if err != nil {
		return nil, "", err
	}
	params := url.Values{"q": {q}, "fields": {"nextPageToken,incompleteSearch,files(" + moverGoogleFields + ")"}, "pageSize": {size}}
	if cursor != "" {
		params.Set("pageToken", cursor)
	}
	var page struct {
		Files            []moverGoogleFile
		NextPageToken    string
		IncompleteSearch bool
	}
	if err = m.g.readMetadata(ctx, client, "", params, &page); err != nil {
		return nil, "", err
	}
	if page.IncompleteSearch || cursor != "" && cursor == page.NextPageToken {
		return nil, "", errMoverUnavailable
	}
	return page.Files, page.NextPageToken, nil
}

func (m moverGoogle) list(ctx context.Context, ref MoverRef, cursor string) (MoverPage, error) {
	folder, err := m.stat(ctx, ref)
	if err != nil {
		return MoverPage{}, err
	}
	if !folder.Folder || folder.trashed {
		return MoverPage{}, ErrMissing
	}
	if folder.Unsupported != "" {
		return MoverPage{}, ErrDenied
	}
	files, next, err := m.query(ctx, driveQuote(folder.Ref.ID)+" in parents and trashed = false", cursor, "200")
	page := MoverPage{Next: next}
	for _, f := range files {
		key := f.Name
		if folder.Ref.Key != "" {
			key = folder.Ref.Key + "/" + key
		}
		page.Items = append(page.Items, f.stat(key).MoverNode)
	}
	return page, err
}

func (m moverGoogle) open(ctx context.Context, n moverStat, offset int64) (moverBody, error) {
	client, err := m.client(ctx)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, driveAPI+"/files/"+url.PathEscape(n.Ref.ID)+"?alt=media", nil)
	if err != nil {
		return nil, err
	}
	want := http.StatusOK
	if offset > 0 {
		want = http.StatusPartialContent
		req.Header.Set("Range", fmt.Sprintf("bytes=%d-", offset))
	}
	resp, err := client.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, errMoverUnavailable
	}
	if resp.StatusCode == want && (offset == 0 || strings.HasPrefix(resp.Header.Get("Content-Range"), fmt.Sprintf("bytes %d-", offset))) {
		return resp.Body, nil
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		return nil, m.g.driveError(resp, "download")
	}
	return nil, errMoverUnavailable
}

func (m moverGoogle) trash(ctx context.Context, n moverStat) error {
	m.g.edit.Lock()
	defer m.g.edit.Unlock()
	client, err := m.client(ctx)
	if err != nil {
		return err
	}
	err = m.g.patchDrive(ctx, client, n.Ref.ID, "trash", url.Values{}, map[string]any{"trashed": true})
	m.g.mu.Lock()
	clear(m.g.paths)
	m.g.mu.Unlock()
	return err
}

func (m moverGoogle) trashFolder(ctx context.Context, n moverStat) error {
	files, next, err := m.query(ctx, driveQuote(n.Ref.ID)+" in parents and trashed = false", "", "1")
	if err != nil {
		return err
	}
	if len(files) > 0 || next != "" {
		return ErrTransferChanged
	}
	return m.trash(ctx, n)
}

func (m moverGoogle) permissions(ctx context.Context, id string) (map[string]permission703, error) {
	client, err := m.client(ctx)
	if err != nil {
		return nil, err
	}
	out := map[string]permission703{}
	params := url.Values{"fields": {"nextPageToken,permissions(" + permissionFields703 + ")"}, "pageSize": {"100"}}
	for range 20 {
		var page struct {
			Permissions   []permission703
			NextPageToken string
		}
		if err = m.g.readMetadata(ctx, client, id+"/permissions", params, &page); err != nil {
			return nil, err
		}
		for _, p := range page.Permissions {
			if !p.Deleted {
				out[p.ID] = p
			}
		}
		if page.NextPageToken == "" {
			return out, nil
		}
		params.Set("pageToken", page.NextPageToken)
	}
	return nil, ErrTransferLimit
}

// moverShares allows a shared source to leave only when each person keeps at
// least the same role on the target. A link cannot survive a new file ID.
func moverShares(ctx context.Context, src *gdriveConnector, from string, dst *gdriveConnector, to string) error {
	rank := map[string]int{"reader": 1, "commenter": 2, "writer": 3, "owner": 3}
	have, err := moverGoogle{src}.permissions(ctx, from)
	if err != nil {
		return err
	}
	keep, err := moverGoogle{dst}.permissions(ctx, to)
	if errors.Is(err, ErrDenied) || errors.Is(err, ErrMissing) {
		return ErrMoverShared
	}
	if err != nil {
		return err
	}
	if len(have) == 0 {
		return ErrMoverShared
	}
	for id, p := range have {
		q, ok := keep[id]
		if id == "" || !ok || p.Type != "user" && p.Type != "group" || q.Type != p.Type || rank[p.Role] == 0 || rank[q.Role] < rank[p.Role] {
			return ErrMoverShared
		}
	}
	return nil
}

// moverPost sends one JSON request and never exposes the transport error.
func (m moverGoogle) post(ctx context.Context, target string, body map[string]any, header http.Header) (*http.Response, error) {
	raw, err := json.Marshal(body)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target, bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	for k, v := range header {
		req.Header[k] = v
	}
	req.Header.Set("Content-Type", "application/json; charset=UTF-8")
	resp, err := m.g.poolUploadDo(req)
	if err == nil && resp.StatusCode != http.StatusOK {
		defer resp.Body.Close()
		err = poolUploadError(resp)
		io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		return nil, err
	}
	return resp, err
}
