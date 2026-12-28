package connectors

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/oauth2"
)

// ErrRangeNotSatisfiable signals a valid file size with an out-of-bounds byte range.
var ErrRangeNotSatisfiable = errors.New("requested byte range is not satisfiable")

const poolMediaFields = "id,name,mimeType,parents,trashed,driveId,size,modifiedTime,ownedByMe,shared,owners(permissionId,emailAddress,displayName),capabilities(canDownload,canListChildren,canAddChildren,canRename,canTrash,canMoveItemWithinDrive,canCopy)"

// PoolMediaItem carries Drive metadata plus write/download capability flags.
type PoolMediaItem struct {
	PoolFile
	CanRename              bool
	CanTrash               bool
	CanMoveItemWithinDrive bool
	CanCopy                bool
}

// PoolMediaDownload wraps an authorized response stream from Drive.
// Size is the response body length (-1 when unknown, such as exports).
type PoolMediaDownload struct {
	Body       io.ReadCloser
	File       PoolMediaItem
	ETag       string
	Size       int64
	RangeStart int64
	RangeEnd   int64
	Ranged     bool
}

// PoolMediaSource provides live read, preview, export, and reversible file
// management over a Google My Drive folder pool. Writes never auto-retry and
// never overwrite existing names.
type PoolMediaSource interface {
	PoolMediaStat(ctx context.Context, fileID string) (PoolMediaItem, error)
	PoolMediaDownload(ctx context.Context, fileID, byteRange string) (PoolMediaDownload, error)
	PoolMediaExport(ctx context.Context, fileID, mimeType string) (io.ReadCloser, PoolMediaItem, error)
	PoolMediaThumbnail(ctx context.Context, fileID string) (io.ReadCloser, int64, error)
	PoolMediaNameTaken(ctx context.Context, parentID, name string) (bool, error)
	PoolMediaCreateFolder(ctx context.Context, parentID, name string) (PoolFile, error)
	PoolMediaRename(ctx context.Context, expectedParent, fileID, name string) (PoolFile, error)
	PoolMediaMove(ctx context.Context, fileID, fromParentID, toParentID string) (PoolFile, error)
	PoolMediaTrash(ctx context.Context, expectedParent, fileID string) error
}

// ValidPoolMediaName rejects empty, dot, path-separator, control, invalid UTF-8,
// and overly long Drive names.
func ValidPoolMediaName(name string) bool {
	if !utf8.ValidString(name) || utf8.RuneCountInString(name) > 255 {
		return false
	}
	return file701Name(name)
}

func validPoolMediaID(id string) bool {
	return googleReadID.MatchString(id) && id != "root"
}

// PoolGoogleExportMIME returns true when targetMIME is an allowed safe export
// target for the given Google Workspace native MIME type.
func PoolGoogleExportMIME(sourceMIME, targetMIME string) bool {
	switch sourceMIME {
	case "application/vnd.google-apps.document":
		return targetMIME == "application/pdf" ||
			targetMIME == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
	case "application/vnd.google-apps.spreadsheet":
		return targetMIME == "application/pdf" ||
			targetMIME == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
	case "application/vnd.google-apps.presentation":
		return targetMIME == "application/pdf" ||
			targetMIME == "application/vnd.openxmlformats-officedocument.presentationml.presentation"
	case "application/vnd.google-apps.drawing":
		return targetMIME == "application/pdf" || targetMIME == "image/png"
	default:
		return false
	}
}

type poolMediaJSON struct {
	ID, Name, MimeType, DriveID string
	Parents                     []string
	Trashed, OwnedByMe          *bool
	Shared                      bool
	Size                        *int64 `json:",string"`
	ModifiedTime                time.Time
	Owners                      []poolUser
	Capabilities                struct {
		CanDownload            bool
		CanListChildren        bool
		CanAddChildren         bool
		CanRename              bool
		CanTrash               bool
		CanMoveItemWithinDrive bool
		CanCopy                bool
	}
}

func (f poolMediaJSON) valid() bool {
	return googleReadID.MatchString(f.ID) && f.MimeType != "" && f.Trashed != nil && !*f.Trashed &&
		f.DriveID == "" && f.OwnedByMe != nil && len(f.Owners) == 1 && f.Owners[0].PermissionID != ""
}

func (f poolMediaJSON) item() PoolMediaItem {
	pf := PoolFile{
		ID: f.ID, Name: f.Name, MimeType: f.MimeType, Size: f.Size, ModifiedAt: f.ModifiedTime,
		Owner: f.Owners[0].identity(), Folder: f.MimeType == folderMime, OwnedByMe: *f.OwnedByMe, Shared: f.Shared,
		CanDownload: f.Capabilities.CanDownload, CanListChildren: f.Capabilities.CanListChildren,
		CanAddChildren: f.Capabilities.CanAddChildren,
	}
	if len(f.Parents) == 1 {
		pf.ParentID = f.Parents[0]
	}
	return PoolMediaItem{
		PoolFile:               pf,
		CanRename:              f.Capabilities.CanRename,
		CanTrash:               f.Capabilities.CanTrash,
		CanMoveItemWithinDrive: f.Capabilities.CanMoveItemWithinDrive,
		CanCopy:                f.Capabilities.CanCopy,
	}
}

func (c *gdriveConnector) poolMediaClient(ctx context.Context) (*http.Client, error) {
	client, err := c.poolClient(ctx)
	if err != nil {
		return nil, err
	}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return client, nil
}

func (c *gdriveConnector) poolMediaDo(req *http.Request, client *http.Client) (*http.Response, error) {
	resp, err := client.Do(req)
	if err != nil {
		var oauthErr *oauth2.RetrieveError
		if errors.As(err, &oauthErr) && oauthErr.ErrorCode == "invalid_grant" {
			return nil, ErrGoogleAccountDenied
		}
		return nil, poolError(req.Context(), err)
	}
	return resp, nil
}

func (c *gdriveConnector) poolMediaRespErr(ctx context.Context, resp *http.Response, op string) error {
	if resp.StatusCode == http.StatusUnauthorized {
		return ErrGoogleAccountDenied
	}
	return poolError(ctx, c.driveError(resp, op))
}

func (c *gdriveConnector) poolMediaStat(ctx context.Context, client *http.Client, id string) (PoolMediaItem, error) {
	if !validPoolMediaID(id) {
		return PoolMediaItem{}, ErrInvalidPath
	}
	q := url.Values{"fields": {poolMediaFields}, "supportsAllDrives": {"true"}}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, driveAPI+"/files/"+url.PathEscape(id)+"?"+q.Encode(), nil)
	if err != nil {
		return PoolMediaItem{}, poolError(ctx, err)
	}
	resp, err := c.poolMediaDo(req, client)
	if err != nil {
		return PoolMediaItem{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return PoolMediaItem{}, c.poolMediaRespErr(ctx, resp, "category")
	}
	var f poolMediaJSON
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&f); err != nil {
		return PoolMediaItem{}, ErrPoolUnavailable
	}
	switch {
	case f.DriveID != "" || f.MimeType == shortcutMime:
		return PoolMediaItem{}, ErrNotSupported
	case f.Trashed != nil && *f.Trashed:
		return PoolMediaItem{}, ErrMissing
	case !f.valid() || f.ID != id:
		return PoolMediaItem{}, ErrPoolUnavailable
	}
	return f.item(), nil
}

func (c *gdriveConnector) PoolMediaStat(ctx context.Context, fileID string) (PoolMediaItem, error) {
	client, err := c.poolMediaClient(ctx)
	if err != nil {
		return PoolMediaItem{}, err
	}
	return c.poolMediaStat(ctx, client, fileID)
}

func (c *gdriveConnector) PoolMediaDownload(ctx context.Context, fileID, byteRange string) (PoolMediaDownload, error) {
	client, err := c.poolMediaClient(ctx)
	if err != nil {
		return PoolMediaDownload{}, err
	}
	item, err := c.poolMediaStat(ctx, client, fileID)
	if err != nil {
		return PoolMediaDownload{}, err
	}
	if item.Folder {
		return PoolMediaDownload{}, ErrInvalidPath
	}
	if strings.HasPrefix(item.MimeType, "application/vnd.google-apps.") {
		return PoolMediaDownload{}, ErrNotSupported
	}
	if !item.CanDownload {
		return PoolMediaDownload{}, ErrDenied
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, driveAPI+"/files/"+url.PathEscape(item.ID)+"?alt=media", nil)
	if err != nil {
		return PoolMediaDownload{}, poolError(ctx, err)
	}
	var start, end int64
	ranged := byteRange != ""
	if ranged {
		if item.Size == nil || *item.Size <= 0 {
			return PoolMediaDownload{}, ErrRangeNotSatisfiable
		}
		var ok bool
		start, end, ok = MediaRange(byteRange, *item.Size)
		if !ok {
			return PoolMediaDownload{}, ErrRangeNotSatisfiable
		}
		req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", start, end))
	}
	resp, err := c.poolMediaDo(req, client)
	if err != nil {
		return PoolMediaDownload{}, err
	}
	if resp.StatusCode >= 300 {
		defer resp.Body.Close()
		return PoolMediaDownload{}, c.poolMediaRespErr(ctx, resp, "download")
	}
	out := PoolMediaDownload{
		Body: resp.Body,
		File: item,
		ETag: resp.Header.Get("ETag"),
		Size: -1,
	}
	if ranged {
		expected := fmt.Sprintf("bytes %d-%d/%d", start, end, *item.Size)
		if resp.StatusCode != http.StatusPartialContent || resp.Header.Get("Content-Range") != expected {
			resp.Body.Close()
			return PoolMediaDownload{}, ErrNotSupported
		}
		out.Ranged, out.RangeStart, out.RangeEnd, out.Size = true, start, end, end-start+1
		return out, nil
	}
	if resp.StatusCode != http.StatusOK {
		resp.Body.Close()
		return PoolMediaDownload{}, ErrPoolUnavailable
	}
	if item.Size != nil {
		out.Size = *item.Size
	} else if resp.ContentLength >= 0 {
		out.Size = resp.ContentLength
	}
	return out, nil
}

func (c *gdriveConnector) PoolMediaExport(ctx context.Context, fileID, mimeType string) (io.ReadCloser, PoolMediaItem, error) {
	client, err := c.poolMediaClient(ctx)
	if err != nil {
		return nil, PoolMediaItem{}, err
	}
	item, err := c.poolMediaStat(ctx, client, fileID)
	if err != nil {
		return nil, PoolMediaItem{}, err
	}
	if !PoolGoogleExportMIME(item.MimeType, mimeType) {
		return nil, PoolMediaItem{}, ErrNotSupported
	}
	if !item.CanDownload {
		return nil, PoolMediaItem{}, ErrDenied
	}
	q := url.Values{"mimeType": {mimeType}}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, driveAPI+"/files/"+url.PathEscape(item.ID)+"/export?"+q.Encode(), nil)
	if err != nil {
		return nil, PoolMediaItem{}, poolError(ctx, err)
	}
	resp, err := c.poolMediaDo(req, client)
	if err != nil {
		return nil, PoolMediaItem{}, err
	}
	if resp.StatusCode != http.StatusOK {
		defer resp.Body.Close()
		return nil, PoolMediaItem{}, c.poolMediaRespErr(ctx, resp, "export")
	}
	return resp.Body, item, nil
}

func (c *gdriveConnector) PoolMediaThumbnail(ctx context.Context, fileID string) (io.ReadCloser, int64, error) {
	client, err := c.poolMediaClient(ctx)
	if err != nil {
		return nil, 0, err
	}
	item, err := c.poolMediaStat(ctx, client, fileID)
	if err != nil {
		return nil, 0, err
	}
	if item.Folder {
		return nil, 0, ErrInvalidPath
	}
	if !item.CanDownload {
		return nil, 0, ErrDenied
	}
	q := url.Values{"fields": {"thumbnailLink"}, "supportsAllDrives": {"true"}}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, driveAPI+"/files/"+url.PathEscape(item.ID)+"?"+q.Encode(), nil)
	if err != nil {
		return nil, 0, poolError(ctx, err)
	}
	resp, err := c.poolMediaDo(req, client)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return nil, 0, c.poolMediaRespErr(ctx, resp, "thumbnail")
	}
	var meta struct {
		Thumbnail string `json:"thumbnailLink"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&meta); err != nil {
		return nil, 0, ErrPoolUnavailable
	}
	u, err := url.Parse(meta.Thumbnail)
	if err != nil || u.Scheme != "https" || u.User != nil || !strings.HasSuffix(u.Host, ".googleusercontent.com") {
		return nil, 0, ErrNotSupported
	}
	treq, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, 0, poolError(ctx, err)
	}
	tresp, err := client.Do(treq)
	if err != nil {
		return nil, 0, poolError(ctx, err)
	}
	if tresp.StatusCode != http.StatusOK {
		tresp.Body.Close()
		return nil, 0, ErrMissing
	}
	return tresp.Body, tresp.ContentLength, nil
}
