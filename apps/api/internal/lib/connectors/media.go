package connectors

import (
	"context"
	"fmt"
	"github.com/minio/minio-go/v7"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
)

// Single ranges only. The handler preserves the full object size for Content-Range.
func MediaRange(value string, size int64) (int64, int64, bool) {
	raw, ok := strings.CutPrefix(value, "bytes=")
	left, right, found := strings.Cut(raw, "-")
	if !ok || !found || size <= 0 {
		return 0, 0, false
	}
	number := func(s string) (int64, bool) {
		n, err := strconv.ParseUint(s, 10, 63)
		return int64(n), err == nil
	}
	if left == "" {
		n, ok := number(right)
		return max(0, size-n), size - 1, ok && n > 0
	}
	start, ok := number(left)
	if !ok || start >= size {
		return 0, 0, false
	}
	end := size - 1
	if right != "" {
		n, ok := number(right)
		if !ok || n < start {
			return 0, 0, false
		}
		end = min(end, n)
	}
	return start, end, true
}

func (c *gdriveConnector) mediaRange(ctx context.Context, client *http.Client, op DriveOperation, f driveFile) (io.ReadCloser, Object, error) {
	start, end, ok := MediaRange(op.Range, f.Size)
	if !ok || strings.HasPrefix(f.MimeType, "application/vnd.google-apps.") {
		return nil, Object{}, ErrNotSupported
	}
	req, err := http.NewRequestWithContext(ctx, "GET", driveAPI+"/files/"+url.PathEscape(f.ID)+"?alt=media", nil)
	if err != nil {
		return nil, Object{}, err
	}
	req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", start, end))
	resp, err := client.Do(req)
	if err != nil {
		return nil, Object{}, err
	}
	if resp.StatusCode == http.StatusConflict || resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusNotFound {
		defer resp.Body.Close()
		return nil, Object{}, c.driveError(resp, "range")
	}
	if resp.StatusCode != 206 || resp.Header.Get("Content-Range") != fmt.Sprintf("bytes %d-%d/%d", start, end, f.Size) {
		resp.Body.Close()
		return nil, Object{}, ErrNotSupported
	}
	return resp.Body, Object{ID: f.ID, Key: op.Key, Size: f.Size, ETag: resp.Header.Get("ETag"), LastModified: f.ModTime}, nil
}
func (c *s3Connector) mediaRange(ctx context.Context, op DriveOperation) (io.ReadCloser, Object, error) {
	obj, err := c.StatObject(ctx, op.Key)
	if err != nil {
		return nil, Object{}, err
	}
	start, end, ok := MediaRange(op.Range, obj.Size)
	if !ok {
		return nil, Object{}, ErrNotSupported
	}
	opts := minio.GetObjectOptions{}
	if err = opts.SetRange(start, end); err != nil {
		return nil, Object{}, err
	}
	if obj.ETag != "" {
		opts.SetMatchETag(obj.ETag)
	}
	body, part, headers, err := c.core.GetObject(ctx, c.bucket, c.fullKey(op.Key), opts)
	if err != nil {
		return nil, Object{}, err
	}
	// MinIO also accepts a 200 response when an upstream ignores Range.
	// Never return the object's prefix as a successful seek.
	if headers.Get("Content-Range") != fmt.Sprintf("bytes %d-%d/%d", start, end, obj.Size) ||
		part.Size >= 0 && part.Size != end-start+1 || obj.ETag != "" && toObject(part).ETag != obj.ETag {
		body.Close()
		return nil, Object{}, ErrNotSupported
	}
	return body, obj, nil
}
func (c *smbConnector) mediaRange(ctx context.Context, op DriveOperation) (io.ReadCloser, Object, error) {
	body, obj, err := c.GetObject(ctx, op.Key)
	if err != nil {
		return nil, Object{}, err
	}
	start, _, ok := MediaRange(op.Range, obj.Size)
	seeker, seekable := body.(io.Seeker)
	if !ok || !seekable {
		body.Close()
		return nil, Object{}, ErrNotSupported
	}
	if _, err = seeker.Seek(start, io.SeekStart); err != nil {
		body.Close()
		return nil, Object{}, err
	}
	return body, obj, nil
}

// Never expose Drive's temporary link to the browser or follow it to a third party.
func (c *gdriveConnector) thumbnail(ctx context.Context, client *http.Client, f driveFile) (io.ReadCloser, Object, error) {
	var meta struct {
		Thumbnail string `json:"thumbnailLink"`
	}
	if err := c.readMetadata(ctx, client, f.ID, url.Values{"fields": {"thumbnailLink"}}, &meta); err != nil {
		return nil, Object{}, err
	}
	u, err := url.Parse(meta.Thumbnail)
	if err != nil || u.Scheme != "https" || u.User != nil || !strings.HasSuffix(u.Host, ".googleusercontent.com") {
		return nil, Object{}, ErrNotSupported
	}
	req, err := http.NewRequestWithContext(ctx, "GET", u.String(), nil)
	if err != nil {
		return nil, Object{}, err
	}
	restricted := *client
	restricted.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	resp, err := restricted.Do(req)
	if err != nil {
		return nil, Object{}, err
	}
	if resp.StatusCode != 200 {
		resp.Body.Close()
		return nil, Object{}, ErrMissing
	}
	return resp.Body, Object{ID: f.ID, Key: "thumbnail", Size: resp.ContentLength}, nil
}
