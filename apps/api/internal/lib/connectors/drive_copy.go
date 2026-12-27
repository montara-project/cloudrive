package connectors

import (
	"context"
	"errors"
	"path"
	"strconv"
	"strings"

	"github.com/minio/minio-go/v7"
)

// UploadCopy is exclusive to the web Drive action. Keep go-drive's
// DedupName suffix convention, including the last extension of dotfiles.
// Probe at most 100 candidates to bound requests for a crowded folder.
func UploadCopy(ctx context.Context, editor DriveEditor, op DriveOperation) (string, error) {
	if op.Action != "upload" {
		return "", ErrNotSupported
	}
	ext := path.Ext(op.Key)
	base := strings.TrimSuffix(op.Key, ext)
	for i := 1; i <= 100; i++ {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		op.Key = base + " (" + strconv.Itoa(i) + ")" + ext
		// A failed conditional PUT may already have consumed the body. For S3
		// accounts preflight each candidate and keep If-None-Match on the write.
		if s3, ok := editor.(*s3Connector); ok && s3.b2Drive == nil {
			_, err := s3.StatObject(ctx, op.Key)
			if err == nil {
				continue
			}
			if minio.ToErrorResponse(err).StatusCode != 404 {
				return "", err
			}
		}
		_, _, err := editor.Drive(ctx, op)
		if errors.Is(err, errUploadName) {
			continue
		}
		return op.Key, err
	}
	return "", ErrCollision
}
