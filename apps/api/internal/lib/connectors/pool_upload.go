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
	"strconv"
	"strings"

	"golang.org/x/oauth2"
)

var (
	// ErrPoolStorageFull is a definite rejection, unlike an API rate limit.
	ErrPoolStorageFull = errors.New("Google storage is full")
	// ErrPoolSessionGone means Google no longer knows the resumable session.
	ErrPoolSessionGone = errors.New("Google upload session expired")
	// ErrPoolUploadUnclear leaves the outcome of a request undecided.
	ErrPoolUploadUnclear = errors.New("Google upload did not answer clearly")
)

const googleUploadPath = "/upload/drive/v3/files"

type PoolUploadSpec struct {
	FileID, FolderID, Name, MimeType string
	Size                             int64
}

type PoolUploadProgress struct {
	Offset int64
	Done   bool
}

type PoolUploadedFile struct {
	ID, Name, Parent, MD5, OwnerID string
	Size                           int64
}

// PoolUploadSource only ever creates one new file through a resumable
// session. It cannot overwrite, move, share or delete a Drive file.
type PoolUploadSource interface {
	PoolUploadNameTaken(ctx context.Context, folderID, name string) (bool, error)
	PoolUploadID(ctx context.Context) (string, error)
	PoolUploadStart(ctx context.Context, spec PoolUploadSpec) (session string, err error)
	PoolUploadStatus(ctx context.Context, session string, total int64) (PoolUploadProgress, error)
	PoolUploadSend(ctx context.Context, session string, offset, total int64, chunk []byte) (PoolUploadProgress, error)
	// PoolUploadStop returns nil only once the session can no longer create a file.
	PoolUploadStop(ctx context.Context, session string) error
	PoolUploadFile(ctx context.Context, fileID string) (PoolUploadedFile, error)
}

func poolUploadError(resp *http.Response) error {
	var body struct {
		Error struct{ Errors []struct{ Reason string } }
	}
	_ = json.NewDecoder(io.LimitReader(resp.Body, 8192)).Decode(&body)
	for _, e := range body.Error.Errors {
		switch e.Reason {
		case "storageQuotaExceeded", "quotaExceeded":
			return ErrPoolStorageFull
		case "rateLimitExceeded", "userRateLimitExceeded", "dailyLimitExceeded", "sharingRateLimitExceeded":
			return ErrGoogleQuota
		}
	}
	switch resp.StatusCode {
	case 401, 403:
		return ErrDenied
	case 404, 410:
		return ErrMissing
	case 409:
		return ErrCollision
	case 429:
		return ErrGoogleQuota
	}
	return fmt.Errorf("%w: status %d", ErrPoolUploadUnclear, resp.StatusCode)
}

// Transport errors can quote the session URI, which is itself a credential.
func (c *gdriveConnector) poolUploadDo(req *http.Request) (*http.Response, error) {
	client, err := c.client(req.Context())
	if err != nil {
		return nil, err
	}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	resp, err := client.Do(req)
	if err != nil {
		if req.Context().Err() != nil {
			return nil, req.Context().Err()
		}
		var grant *oauth2.RetrieveError
		if errors.As(err, &grant) && grant.ErrorCode == "invalid_grant" {
			return nil, ErrDenied
		}
		return nil, ErrPoolUploadUnclear
	}
	return resp, nil
}

func (c *gdriveConnector) poolUploadRead(ctx context.Context, path string, q url.Values, dst any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, driveAPI+"/files"+path+"?"+q.Encode(), nil)
	if err != nil {
		return err
	}
	resp, err := c.poolUploadDo(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return poolUploadError(resp)
	}
	if json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(dst) != nil {
		return ErrPoolUploadUnclear
	}
	return nil
}

func (c *gdriveConnector) PoolUploadNameTaken(ctx context.Context, folderID, name string) (bool, error) {
	var page struct {
		Files            []struct{ ID string }
		NextPageToken    string
		IncompleteSearch bool
	}
	err := c.poolUploadRead(ctx, "", url.Values{"q": {driveNameQuery(name, folderID)}, "pageSize": {"1"}, "fields": {"nextPageToken,incompleteSearch,files(id)"}}, &page)
	if err == nil && page.IncompleteSearch {
		err = ErrPoolUploadUnclear
	}
	return len(page.Files) > 0 || page.NextPageToken != "", err
}

func (c *gdriveConnector) PoolUploadID(ctx context.Context) (string, error) {
	var out struct{ IDs []string }
	if err := c.poolUploadRead(ctx, "/generateIds", url.Values{"count": {"1"}, "space": {"drive"}, "type": {"files"}}, &out); err != nil {
		return "", err
	}
	if len(out.IDs) != 1 || !googleReadID.MatchString(out.IDs[0]) {
		return "", ErrPoolUploadUnclear
	}
	return out.IDs[0], nil
}

func (c *gdriveConnector) PoolUploadStart(ctx context.Context, spec PoolUploadSpec) (string, error) {
	meta, err := json.Marshal(map[string]any{"id": spec.FileID, "name": spec.Name, "parents": []string{spec.FolderID}})
	if err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://www.googleapis.com"+googleUploadPath+"?uploadType=resumable&fields=id", bytes.NewReader(meta))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json; charset=UTF-8")
	req.Header.Set("X-Upload-Content-Type", spec.MimeType)
	req.Header.Set("X-Upload-Content-Length", strconv.FormatInt(spec.Size, 10))
	resp, err := c.poolUploadDo(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return "", poolUploadError(resp)
	}
	session := resp.Header.Get("Location")
	if !validPoolSession(session) {
		return "", ErrPoolUploadUnclear
	}
	return session, nil
}

// The session receives the account's bearer token, so pin it to Google.
func validPoolSession(session string) bool {
	u, err := url.Parse(session)
	return err == nil && u.Scheme == "https" && u.Host == "www.googleapis.com" && u.User == nil &&
		u.Path == googleUploadPath && u.Query().Get("upload_id") != ""
}

func (c *gdriveConnector) PoolUploadStatus(ctx context.Context, session string, total int64) (PoolUploadProgress, error) {
	return c.poolUploadPut(ctx, session, fmt.Sprintf("bytes */%d", total), total, nil)
}

func (c *gdriveConnector) PoolUploadSend(ctx context.Context, session string, offset, total int64, chunk []byte) (PoolUploadProgress, error) {
	if len(chunk) == 0 { // An empty file is committed by the status form.
		return c.PoolUploadStatus(ctx, session, total)
	}
	return c.poolUploadPut(ctx, session, fmt.Sprintf("bytes %d-%d/%d", offset, offset+int64(len(chunk))-1, total), total, chunk)
}

func (c *gdriveConnector) poolUploadPut(ctx context.Context, session, span string, total int64, chunk []byte) (PoolUploadProgress, error) {
	var p PoolUploadProgress
	if !validPoolSession(session) {
		return p, ErrPoolSessionGone
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPut, session, bytes.NewReader(chunk))
	if err != nil {
		return p, ErrPoolSessionGone
	}
	req.Header.Set("Content-Range", span)
	resp, err := c.poolUploadDo(req)
	if err != nil {
		return p, err
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case 200, 201:
		return PoolUploadProgress{Offset: total, Done: true}, nil
	case 308:
		// No Range header means nothing has been stored yet.
		if value := resp.Header.Get("Range"); value != "" {
			last, ok := strings.CutPrefix(value, "bytes=0-")
			n, err := strconv.ParseInt(last, 10, 64)
			if !ok || err != nil || n < 0 || n >= total-1 { // all bytes without a file is no answer yet
				return p, ErrPoolUploadUnclear
			}
			p.Offset = n + 1
		}
		return p, nil
	case 404, 410, 499:
		return p, ErrPoolSessionGone
	}
	return p, poolUploadError(resp)
}

func (c *gdriveConnector) PoolUploadStop(ctx context.Context, session string) error {
	if !validPoolSession(session) {
		return ErrPoolUploadUnclear
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, session, nil)
	if err != nil {
		return ErrPoolUploadUnclear
	}
	resp, err := c.poolUploadDo(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case 200, 204, 404, 410, 499: // Google acknowledges a cancelled session with 499.
		return nil
	}
	return poolUploadError(resp)
}

func (c *gdriveConnector) PoolUploadFile(ctx context.Context, fileID string) (PoolUploadedFile, error) {
	var out PoolUploadedFile
	if !googleReadID.MatchString(fileID) {
		return out, ErrInvalidPath
	}
	var f struct {
		ID, Name, MD5Checksum string
		Size                  int64 `json:"size,string"`
		Parents               []string
		Trashed, OwnedByMe    bool
		Owners                []struct{ PermissionID string }
	}
	err := c.poolUploadRead(ctx, "/"+url.PathEscape(fileID), url.Values{"fields": {"id,name,size,md5Checksum,parents,trashed,ownedByMe,owners(permissionId)"}}, &f)
	if err != nil {
		return out, err
	}
	out = PoolUploadedFile{ID: f.ID, Name: f.Name, MD5: f.MD5Checksum, Size: f.Size}
	// Leave a mismatch blank so the caller's comparison fails closed.
	if len(f.Parents) == 1 && !f.Trashed {
		out.Parent = f.Parents[0]
	}
	if len(f.Owners) == 1 && f.OwnedByMe {
		out.OwnerID = f.Owners[0].PermissionID
	}
	return out, nil
}
