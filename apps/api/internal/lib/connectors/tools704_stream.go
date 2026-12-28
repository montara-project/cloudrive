package connectors

import (
	"bytes"
	"context"
	"crypto/md5"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const chunk704 = 8 << 20

func (s *toolSession) media704(ctx context.Context, path string) (io.ReadCloser, error) {
	endpoint := driveAPI + path + "?alt=media"
	client := s.client
	for hop := 0; hop < 3; hop++ {
		req, err := http.NewRequestWithContext(ctx, "GET", endpoint, nil)
		if err != nil {
			return nil, err
		}
		resp, err := client.Do(req)
		if err != nil {
			return nil, err
		}
		if resp.StatusCode == 200 {
			return resp.Body, nil
		}
		resp.Body.Close()
		if resp.StatusCode == 429 {
			return nil, ErrGoogleQuota
		}
		if resp.StatusCode < 300 || resp.StatusCode >= 400 {
			return nil, ErrDenied
		}
		next, e := resp.Location()
		if e != nil || next.Scheme != "https" || next.User != nil || next.Port() != "" || !strings.HasSuffix(next.Hostname(), ".googleusercontent.com") {
			return nil, ErrDenied
		}
		// Signed media URLs must not receive the Drive bearer token.
		client = &http.Client{CheckRedirect: s.client.CheckRedirect}
		endpoint = next.String()
	}
	return nil, ErrDenied
}

func (s *toolSession) begin704(f toolFile, q Tools704Request, rev revision704) (string, error) {
	method, path, metadata := "PATCH", "/upload/drive/v3/files/"+f.ID, []byte("{}")
	if q.Copy {
		method, path = "POST", "/upload/drive/v3/files"
		metadata, _ = json.Marshal(map[string]any{"name": f.Name + " (restored " + rev.ID + ")", "parents": []string{q.Parent}, "mimeType": f.Mime})
	}
	req, err := http.NewRequestWithContext(s.ctx, method, "https://www.googleapis.com"+path+"?uploadType=resumable&fields=id,headRevisionId,md5Checksum,size,parents", bytes.NewReader(metadata))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Upload-Content-Type", rev.Mime)
	req.Header.Set("X-Upload-Content-Length", fmt.Sprint(rev.Size))
	if !q.Copy {
		req.Header.Set("If-Match", f.etag)
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode == 429 || resp.StatusCode == 403 {
		return "", ErrGoogleQuota
	}
	if resp.StatusCode != 200 {
		return "", ErrToolsChanged
	}
	u, e := url.Parse(resp.Header.Get("Location"))
	if e != nil || u.Scheme != "https" || u.Host != "www.googleapis.com" || u.User != nil || u.Path != path || u.RawPath != "" || u.Query().Get("uploadType") != "resumable" || u.Query().Get("upload_id") == "" || u.Fragment != "" {
		return "", ErrDenied
	}
	return u.String(), nil
}

func (s *toolSession) abort704(session string) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "DELETE", session, nil)
	if err == nil {
		if resp, e := s.client.Do(req); e == nil {
			resp.Body.Close()
		}
	}
}

func (s *toolSession) stream704(f toolFile, q Tools704Request, rev revision704, path string) (any, error) {
	// Timeout only stalled I/O. A healthy transfer can run for hours.
	ctx, cancel := context.WithCancel(s.ctx)
	defer cancel()
	watchdog := time.AfterFunc(3*time.Minute, cancel)
	defer watchdog.Stop()
	local := *s
	local.ctx = ctx
	s = &local
	progress := func(phase string, n int64) {
		watchdog.Reset(3 * time.Minute)
		if q.Progress != nil {
			q.Progress(phase, n, rev.Size)
		}
	}
	progress("downloading", 0)
	media, err := s.media704(ctx, path)
	if err != nil {
		return nil, err
	}
	defer media.Close()
	session, err := s.begin704(f, q, rev)
	if err != nil {
		return nil, err
	}
	complete := false
	defer func() {
		if !complete {
			s.abort704(session)
		}
	}()
	digest := md5.New()
	buf := make([]byte, min(int64(chunk704), rev.Size))
	for start := int64(0); ; {
		part := buf[:min(int64(len(buf)), rev.Size-start)]
		progress("downloading", start)
		if _, err = io.ReadFull(media, part); err != nil {
			return nil, ErrStream704
		}
		digest.Write(part)
		end := start + int64(len(part))
		last := end == rev.Size
		if last {
			var extra [1]byte
			if _, e := io.ReadFull(media, extra[:]); e != io.EOF || hex.EncodeToString(digest.Sum(nil)) != rev.Checksum {
				return nil, ErrStream704
			}
			if err = s.checkTarget(f, q, true); err != nil {
				return nil, err
			}
		}
		progress("uploading", start)
		req, e := http.NewRequestWithContext(ctx, "PUT", session, bytes.NewReader(part))
		if e != nil {
			return nil, e
		}
		req.GetBody = nil
		req.Header.Set("Content-Type", rev.Mime)
		if rev.Size > 0 {
			req.Header.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end-1, rev.Size))
		}
		if !q.Copy {
			req.Header.Set("If-Match", f.etag)
		}
		resp, e := s.client.Do(req)
		if e != nil {
			return nil, e
		}
		if resp.StatusCode == 429 || resp.StatusCode == 403 {
			resp.Body.Close()
			return nil, ErrGoogleQuota
		}
		if !last {
			resp.Body.Close()
			if resp.StatusCode != 308 || resp.Header.Get("Range") != fmt.Sprintf("bytes=0-%d", end-1) {
				return nil, ErrStream704
			}
			start = end
			continue
		}
		defer resp.Body.Close()
		if resp.StatusCode != 200 && resp.StatusCode != 201 {
			return nil, ErrStream704
		}
		complete = true
		var updated struct {
			ID, HeadRevisionID, Md5Checksum, Size string
			Parents                               []string
		}
		if json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&updated) != nil {
			return nil, ErrStream704
		}
		validTarget := updated.ID == f.ID && updated.HeadRevisionID != q.Head
		if q.Copy {
			validTarget = updated.ID != f.ID
		}
		if !validTarget || !toolID.MatchString(updated.ID) || updated.HeadRevisionID == "" ||
			updated.Md5Checksum != rev.Checksum || updated.Size != fmt.Sprint(rev.Size) ||
			len(updated.Parents) != 1 || updated.Parents[0] != q.Parent {
			return nil, ErrStream704
		}
		progress("uploading", end)
		return map[string]string{"id": updated.ID, "headRevisionId": updated.HeadRevisionID}, nil
	}
}
