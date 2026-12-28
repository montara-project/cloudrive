package connectors

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"

	"golang.org/x/oauth2"
)

const poolSession = "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=private"

func poolUploadConnector(t *testing.T, answer driveHTTP) *gdriveConnector {
	old := http.DefaultTransport
	http.DefaultTransport = answer
	t.Cleanup(func() { http.DefaultTransport = old })
	return &gdriveConnector{tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "token"})}
}

func TestPoolUploadSendAnswers(t *testing.T) {
	for _, tc := range []struct {
		status     int
		span, body string
		want       PoolUploadProgress
		err        error
	}{
		{200, "", "", PoolUploadProgress{10, true}, nil},
		{308, "bytes=0-3", "", PoolUploadProgress{4, false}, nil},
		{308, "", "", PoolUploadProgress{}, nil},
		{308, "bytes=0-9", "", PoolUploadProgress{}, ErrPoolUploadUnclear},
		{308, "bytes=0-10", "", PoolUploadProgress{}, ErrPoolUploadUnclear},
		{308, "bytes=2-3", "", PoolUploadProgress{}, ErrPoolUploadUnclear},
		{404, "", "", PoolUploadProgress{}, ErrPoolSessionGone},
		{410, "", "", PoolUploadProgress{}, ErrPoolSessionGone},
		{403, "", "storageQuotaExceeded", PoolUploadProgress{}, ErrPoolStorageFull},
		{403, "", "userRateLimitExceeded", PoolUploadProgress{}, ErrGoogleQuota},
		{429, "", "", PoolUploadProgress{}, ErrGoogleQuota},
		{403, "", "insufficientFilePermissions", PoolUploadProgress{}, ErrDenied},
		{503, "", "", PoolUploadProgress{}, ErrPoolUploadUnclear},
	} {
		c := poolUploadConnector(t, func(r *http.Request) (*http.Response, error) {
			if r.Header.Get("Content-Range") != "bytes 0-3/10" || r.ContentLength != 4 {
				t.Error("bad range", r.Header)
			}
			res := &http.Response{StatusCode: tc.status, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(`{"error":{"errors":[{"reason":"` + tc.body + `"}]}}`))}
			if tc.span != "" {
				res.Header.Set("Range", tc.span)
			}
			return res, nil
		})
		if got, err := c.PoolUploadSend(t.Context(), poolSession, 0, 10, []byte("data")); got != tc.want || !errors.Is(err, tc.err) {
			t.Errorf("%+v: got %+v %v", tc, got, err)
		}
	}
}

func TestPoolUploadSessionStaysPrivate(t *testing.T) {
	c := poolUploadConnector(t, func(*http.Request) (*http.Response, error) { return nil, io.ErrUnexpectedEOF })
	_, err := c.PoolUploadSend(t.Context(), poolSession, 0, 10, []byte("data"))
	if !errors.Is(err, ErrPoolUploadUnclear) || strings.Contains(err.Error(), "private") {
		t.Fatal(err)
	}
	for _, location := range []string{"", "https://evil.example/upload/drive/v3/files?upload_id=x", "http://www.googleapis.com/upload/drive/v3/files?upload_id=x",
		"https://www.googleapis.com/drive/v3/files/x?upload_id=x", "https://a@www.googleapis.com/upload/drive/v3/files?upload_id=x", "https://www.googleapis.com/upload/drive/v3/files"} {
		c := poolUploadConnector(t, func(*http.Request) (*http.Response, error) {
			return &http.Response{StatusCode: 200, Header: http.Header{"Location": {location}}, Body: http.NoBody}, nil
		})
		if s, err := c.PoolUploadStart(t.Context(), PoolUploadSpec{}); err == nil || s != "" {
			t.Errorf("accepted %q", location)
		}
	}
}
