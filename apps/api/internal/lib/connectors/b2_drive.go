package connectors

import (
	"bytes"
	"context"
	"crypto/md5"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"io"
	"log/slog"
	"sync"
	"time"

	"github.com/minio/minio-go/v7"
)

// A reservation covers all Drive connectors in this API process, even aliases
// with different credentials or root prefixes pointing at the same object.
// B2 does not document conditional Complete. External writers and other API
// processes can still race between the final HEAD and Complete.
var b2Reservations sync.Map

func newB2DriveCore(endpoint string, opts minio.Options) (*minio.Core, error) {
	// Never let the SDK silently replay Complete after an ambiguous response.
	opts.MaxRetries = 1
	return minio.NewCore(endpoint, &opts)
}

func (c *s3Connector) uploadB2(ctx context.Context, op DriveOperation) error {
	key := c.fullKey(op.Key)
	if op.Size < 0 {
		return ErrInvalidPath
	}
	slot := [2]string{c.bucket, key}
	if _, busy := b2Reservations.LoadOrStore(slot, struct{}{}); busy {
		return errUploadName
	}
	defer b2Reservations.Delete(slot)

	core := c.b2Drive
	check := func(conflict error) error {
		_, err := core.StatObject(ctx, c.bucket, key, minio.StatObjectOptions{})
		if err == nil {
			return conflict
		}
		// MinIO fabricates NoSuchKey for any empty 404, including a proxy 404.
		e := minio.ToErrorResponse(err)
		if e.StatusCode == 404 && e.Code == "NoSuchKey" && e.RequestID != "" {
			return nil
		}
		return b2Failure("head", err)
	}
	if err := check(errUploadName); err != nil {
		return err
	}
	id, err := core.NewMultipartUpload(ctx, c.bucket, key, minio.PutObjectOptions{ContentType: op.ContentType})
	if err != nil || id == "" {
		return b2Failure("start", err)
	}
	completed := false
	defer func() {
		if completed {
			return
		}
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		defer cancel()
		if err := core.AbortMultipartUpload(cleanup, c.bucket, key, id); err != nil {
			b2Failure("abort", err)
		}
	}()

	// Hash bounded parts before signing. Core sends exact lengths, without
	// aws-chunked framing or automatic CRC trailers. Include an empty final part.
	const partSize = 8 << 20
	buf := make([]byte, min(op.Size, partSize))
	var parts []minio.CompletePart
	for left := op.Size; left > 0 || len(parts) == 0; {
		chunk := buf[:min(left, partSize)]
		if _, err := io.ReadFull(op.Body, chunk); err != nil {
			return b2Failure("read", err)
		}
		md := md5.Sum(chunk)
		sha := sha256.Sum256(chunk)
		n := len(parts) + 1
		part, err := core.PutObjectPart(ctx, c.bucket, key, id, n, bytes.NewReader(chunk), int64(len(chunk)), minio.PutObjectPartOptions{
			Md5Base64:            base64.StdEncoding.EncodeToString(md[:]),
			Sha256Hex:            hex.EncodeToString(sha[:]),
			DisableContentSha256: true,
		})
		if err != nil || part.ETag == "" {
			return b2Failure("part", err)
		}
		parts = append(parts, minio.CompletePart{PartNumber: n, ETag: part.ETag})
		left -= int64(len(chunk))
	}
	// After consuming the body a collision must go back to the client, never
	// retry the next Keep Both candidate with an exhausted reader.
	if err := check(ErrCollision); err != nil {
		return err
	}
	result, err := core.CompleteMultipartUpload(ctx, c.bucket, key, id, parts, minio.PutObjectOptions{})
	if err != nil || result.Bucket != c.bucket || result.Key != key || result.ETag == "" {
		return b2Failure("complete", err)
	}
	completed = true
	return nil
}

// B2UploadError contains only a fixed public message. Provider errors may
// contain a signed URL, credentials or a private object name.
type B2UploadError struct{ message string }

// ErrB2Unconfirmed means a new version might already be visible. Callers must
// not automatically replay or choose another name.
var ErrB2Unconfirmed = &B2UploadError{"Backblaze B2 did not confirm the upload. Refresh the folder before retrying."}

func (e *B2UploadError) Error() string { return e.message }

func b2Failure(stage string, err error) error {
	e := minio.ToErrorResponse(err)
	code := e.Code
	message := "Backblaze B2 could not accept the upload. Check the bucket and connection."
	switch code {
	case "AccessDenied", "Unauthorized", "InvalidAccessKeyId":
		message = "Backblaze B2 denied access. Check the application key and bucket read and write permissions."
	case "AuthorizationHeaderMalformed", "SignatureDoesNotMatch", "RequestTimeTooSkewed":
		message = "Backblaze B2 rejected the request signature. Check the region, credentials and server clock."
	case "BadDigest", "InvalidDigest", "XAmzContentSHA256Mismatch":
		message = "Backblaze B2 rejected the upload checksum. Retry the upload."
	case "NotImplemented", "NoSuchUpload", "InvalidPartOrder", "InvalidRequest", "InvalidArgument", "EntityTooSmall", "InvalidPart":
		message = "Backblaze B2 rejected the multipart upload. Check the endpoint and file size."
	case "NoSuchBucket":
		message = "Backblaze B2 could not find the bucket. Check the storage settings."
	case "SlowDown", "InternalError", "RequestTimeout", "ServiceUnavailable", "TooManyRequests":
		message = "Backblaze B2 is busy. Try again later."
	case "StorageCapExceeded", "CapExceeded", "QuotaExceeded":
		message = "Backblaze B2 storage limit reached. Check the account limits."
	case "PreconditionFailed", "ConditionalRequestConflict", "Conflict", "NoSuchKey":
		// Preserve only recognized codes for logging.
	default:
		code = "Unknown"
	}
	if code == "Unknown" || code == "NoSuchKey" {
		if stage == "head" {
			message = "Could not verify whether the file exists on Backblaze B2. Check read access."
		}
		if stage == "read" {
			message = "The upload ended before all file data was received."
		}
		if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
			message = "The Backblaze B2 upload was interrupted. Check the connection."
		}
	}
	slog.Warn("B2 Drive upload failed", "stage", stage, "code", code, "status", e.StatusCode)
	if stage == "complete" {
		if e.StatusCode == 409 || e.StatusCode == 412 {
			return ErrCollision
		}
		return ErrB2Unconfirmed
	}
	return &B2UploadError{message}
}
