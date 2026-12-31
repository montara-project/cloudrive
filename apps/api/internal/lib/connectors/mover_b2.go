package connectors

import (
	"context"
	"net/http"
	"time"

	"github.com/minio/minio-go/v7"
)

// hideB2 adds one delete marker and returns its version ID. B2 has no
// conditional delete, so the caller checks afterwards what was hidden.
func (m moverS3) hideB2(ctx context.Context, full string) (string, error) {
	// The no-retry client prevents a lost response creating multiple markers.
	objects := make(chan minio.ObjectInfo, 1)
	objects <- minio.ObjectInfo{Key: full}
	close(objects)
	result, ok := <-m.s.b2Drive.RemoveObjectsWithResult(ctx, m.s.bucket, objects, minio.RemoveObjectsOptions{})
	if result.Err != nil {
		return "", moverS3Error(ctx, result.Err)
	}
	if !ok || result.ObjectName != full || !result.DeleteMarker || result.DeleteMarkerVersionID == "null" {
		return "", errMoverUnavailable
	}
	return result.DeleteMarkerVersionID, nil
}

// hideAmazon deletes only while the planned ETag is current. The SDK has no
// If-Match on DELETE.
func (m moverS3) hideAmazon(ctx context.Context, full, etag string) (string, error) {
	header := http.Header{"If-Match": {`"` + etag + `"`}}
	u, err := m.s.core.PresignHeader(ctx, http.MethodDelete, m.s.bucket, full, time.Minute, nil, header)
	if err != nil {
		return "", errMoverUnavailable
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, u.String(), nil)
	if err != nil {
		return "", errMoverUnavailable
	}
	req.Header = header
	client := http.Client{Transport: m.s.options.Transport, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, err := client.Do(req)
	if err != nil {
		return "", errMoverUnavailable
	}
	defer resp.Body.Close()
	switch {
	case resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusUnauthorized:
		return "", ErrDenied
	case resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNoContent || resp.Header.Get("X-Amz-Delete-Marker") != "true":
		return "", errMoverUnavailable
	}
	return resp.Header.Get("X-Amz-Version-Id"), nil
}
