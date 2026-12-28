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
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/s3utils"
)

// Stored as x-amz-meta-cloudrive-transfer.
const moverS3Tag = "Cloudrive-Transfer"

type moverS3 struct{ s *s3Connector }

func moverTag(meta map[string]string) string {
	for k, v := range meta {
		if strings.EqualFold(k, moverS3Tag) {
			return v
		}
	}
	return ""
}

func moverS3Error(ctx context.Context, err error) error {
	if err == nil {
		return nil
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	e := minio.ToErrorResponse(err)
	switch e.Code {
	case "StorageCapExceeded", "CapExceeded", "QuotaExceeded", "XMinioStorageFull", "InsufficientStorage":
		return ErrPoolStorageFull
	}
	switch e.StatusCode {
	case 401, 403:
		return ErrDenied
	case 404:
		return ErrMissing
	case 409, 412:
		return ErrCollision
	}
	return errMoverUnavailable
}

func moverKey(key string) bool {
	for part := range strings.SplitSeq(key, "/") {
		if !moverName(part) {
			return false
		}
	}
	return true
}

func (m moverS3) core() *minio.Core {
	if m.s.b2Drive != nil {
		return m.s.b2Drive
	}
	return m.s.core
}

func moverObject(key string, size int64, etag string, modified time.Time) moverStat {
	etag = strings.Trim(etag, `"`)
	// A listing has finer time than HEAD, so compare whole seconds.
	n := moverStat{etag: etag, MoverNode: MoverNode{Ref: MoverRef{Key: key}, Name: baseName(key), Size: size, ModifiedAt: modified}}
	n.Version = moverVersion(key, etag, modified.UTC().Truncate(time.Second).Format(time.RFC3339), itoa(size))
	if etag == "" {
		n.Unsupported = "not_downloadable"
	} else {
		n.Checksum = "etag:" + etag
	}
	if !moverName(n.Name) {
		n.Unsupported = "bad_name"
	}
	return n
}

func moverPrefix(key string) moverStat {
	n := moverStat{MoverNode: MoverNode{Ref: MoverRef{Key: key}, Name: baseName(key), Folder: true, Size: -1, Version: moverVersion(key)}}
	if key != "" && !moverName(n.Name) {
		n.Unsupported = "bad_name"
	}
	return n
}

// versioned reports whether a delete or a replacement keeps the old version.
func (m moverS3) versioned(ctx context.Context) (bool, error) {
	v, err := m.s.client.GetBucketVersioning(ctx, m.s.bucket)
	if err == nil {
		return v.Enabled(), nil
	}
	if status := minio.ToErrorResponse(err).StatusCode; ctx.Err() == nil && status >= 400 && status <= 501 && status != 408 && status != 429 && status != 500 {
		return false, nil // not proven
	}
	return false, moverS3Error(ctx, err)
}

// moverDeletes reports whether the provider documents If-Match on DELETE. B2
// does not, and MinIO was seen to accept and ignore it, which would hide a
// newer version written by someone else. B2 uses a checked delete marker instead.
var moverDeletes = moverAmazon

func moverAmazon(c *s3Connector) bool {
	return c.b2Drive == nil && s3utils.IsAmazonEndpoint(*c.client.EndpointURL())
}

func (m moverS3) blocked(ctx context.Context) (string, error) {
	if m.s.b2Drive == nil && !moverDeletes(m.s) {
		return "move_unsupported", nil
	}
	ok, err := m.versioned(ctx)
	if ok || err != nil {
		return "", err
	}
	return "move_unsupported", nil
}

func (m moverS3) head(ctx context.Context, key string) (moverStat, string, error) {
	info, err := m.core().StatObject(ctx, m.s.bucket, m.s.fullKey(key), minio.StatObjectOptions{})
	if err != nil {
		e := minio.ToErrorResponse(err)
		// The SDK reports a proxy's empty 404 as NoSuchKey too.
		if m.s.b2Drive != nil && e.StatusCode == 404 && e.RequestID == "" {
			return moverStat{}, "", errMoverUnavailable
		}
		return moverStat{}, "", moverS3Error(ctx, err)
	}
	n := moverObject(key, info.Size, info.ETag, info.LastModified)
	n.versionID = info.VersionID
	n.put = minio.PutObjectOptions{
		ContentType: info.ContentType, ContentEncoding: info.Metadata.Get("Content-Encoding"), ContentDisposition: info.Metadata.Get("Content-Disposition"),
		ContentLanguage: info.Metadata.Get("Content-Language"), CacheControl: info.Metadata.Get("Cache-Control"), UserMetadata: info.UserMetadata,
	}
	return n, info.VersionID, nil
}

// populated reports whether any key exists below a folder.
func (m moverS3) populated(ctx context.Context, key string) (bool, error) {
	page, err := m.s.ListObjects(ctx, key+"/", "", "", 1)
	return len(page.Objects) > 0, moverS3Error(ctx, err)
}

// stat prefers a file when a file and a folder share one name.
func (m moverS3) stat(ctx context.Context, ref MoverRef) (moverStat, error) {
	if ref.ID != "" {
		return moverStat{}, ErrInvalidPath
	}
	if ref.Key == "" {
		n := moverPrefix("")
		n.MoveBlocked = "denied"
		_, err := m.s.ListObjects(ctx, "", "/", "", 1)
		return n, moverS3Error(ctx, err)
	}
	if !moverKey(ref.Key) {
		return moverStat{}, ErrInvalidPath
	}
	n, _, err := m.head(ctx, ref.Key)
	if errors.Is(err, ErrMissing) {
		ok, e := m.populated(ctx, ref.Key)
		if e != nil {
			return n, e
		}
		if ok {
			n, err = moverPrefix(ref.Key), nil
		}
	}
	if err != nil {
		return n, err
	}
	n.MoveBlocked, err = m.blocked(ctx)
	return n, err
}

func (m moverS3) list(ctx context.Context, ref MoverRef, cursor string) (MoverPage, error) {
	if ref.ID != "" || ref.Key != "" && !moverKey(ref.Key) {
		return MoverPage{}, ErrInvalidPath
	}
	prefix := ref.Key
	if prefix != "" {
		prefix += "/"
	}
	page, err := m.s.ListObjects(ctx, prefix, "/", cursor, 200)
	if err != nil {
		return MoverPage{}, moverS3Error(ctx, err)
	}
	if page.IsTruncated && (page.NextContinuationToken == "" || page.NextContinuationToken == cursor) {
		return MoverPage{}, errMoverUnavailable
	}
	if prefix != "" && cursor == "" && len(page.Objects)+len(page.CommonPrefixes) == 0 {
		return MoverPage{}, ErrMissing
	}
	blocked, err := m.blocked(ctx)
	if err != nil {
		return MoverPage{}, err
	}
	var out MoverPage
	if page.IsTruncated {
		out.Next = page.NextContinuationToken
	}
	add := func(n moverStat) {
		n.MoveBlocked = blocked
		out.Items = append(out.Items, n.MoverNode)
	}
	for _, p := range page.CommonPrefixes {
		n := moverPrefix(strings.TrimSuffix(p, "/"))
		if !strings.HasPrefix(p, prefix) || !moverName(strings.TrimSuffix(strings.TrimPrefix(p, prefix), "/")) {
			n.Unsupported = "bad_name"
		}
		add(n)
	}
	for _, o := range page.Objects {
		if o.Key == prefix && o.Size == 0 {
			continue // the folder's own marker
		}
		n := moverObject(o.Key, o.Size, o.ETag, o.LastModified)
		if !strings.HasPrefix(o.Key, prefix) || !moverName(strings.TrimPrefix(o.Key, prefix)) {
			n.Unsupported = "bad_name"
		}
		add(n)
	}
	return out, nil
}

// open pins the bytes to the ETag that was planned.
func (m moverS3) open(ctx context.Context, n moverStat, offset int64) (moverBody, error) {
	opts := minio.GetObjectOptions{}
	if err := opts.SetMatchETag(n.etag); err != nil {
		return nil, ErrTransferChanged
	}
	if offset > 0 {
		if err := opts.SetRange(offset, 0); err != nil {
			return nil, err
		}
	}
	body, info, header, err := m.core().GetObject(ctx, m.s.bucket, m.s.fullKey(n.Ref.Key), opts)
	if err != nil {
		if err = moverS3Error(ctx, err); errors.Is(err, ErrCollision) {
			err = ErrTransferChanged // the precondition failed
		}
		return nil, err
	}
	if strings.Trim(info.ETag, `"`) != n.etag || offset > 0 && !strings.HasPrefix(header.Get("Content-Range"), "bytes "+itoa(offset)+"-") {
		body.Close()
		return nil, ErrTransferChanged
	}
	return body, nil
}

// trash adds a delete marker. The caller has just matched the source.
func (m moverS3) trash(ctx context.Context, n moverStat) error {
	if reason, err := m.blocked(ctx); err != nil {
		return err
	} else if reason != "" {
		return ErrNotSupported
	}
	if m.s.b2Drive != nil {
		return m.hideB2(ctx, n)
	}
	err := m.s.transferRemove(ctx, transferNode{dir: n.Folder, Object: Object{Key: n.Ref.Key, ETag: n.etag, LastModified: n.ModifiedAt}})
	if err == nil || n.Folder {
		return err
	}
	now, _, e := m.head(ctx, n.Ref.Key)
	switch {
	case errors.Is(e, ErrMissing):
		return nil
	case e == nil && now.Version == n.Version:
		return errMoverUnavailable // refused or lost, nothing changed
	case e != nil:
		return e
	}
	return err
}

func (m moverS3) trashFolder(ctx context.Context, n moverStat) error {
	prefix := n.Ref.Key + "/"
	page, err := m.s.ListObjects(ctx, prefix, "", "", 2)
	if err != nil {
		return moverS3Error(ctx, err)
	}
	if len(page.Objects) == 0 && !page.IsTruncated {
		return nil
	}
	if len(page.Objects) != 1 || page.IsTruncated || page.Objects[0].Key != prefix || page.Objects[0].Size != 0 {
		return ErrTransferChanged
	}
	n.etag, n.ModifiedAt = page.Objects[0].ETag, page.Objects[0].LastModified
	return m.trash(ctx, n)
}

// moverConditional remembers buckets that proved they honor If-None-Match.
var moverConditional sync.Map

// guard decides how a write avoids replacing data. A versioned bucket keeps a
// racing writer's object, and settle puts it back. Otherwise the provider must
// prove that it refuses a conditional write to an existing key. The proof writes
// a temporary object, so only the write paths of an approved job may call this.
func (m moverS3) guard(ctx context.Context) (versioned bool, err error) {
	if versioned, err = m.versioned(ctx); versioned || err != nil {
		return versioned, err
	}
	if m.s.b2Drive != nil {
		return false, ErrNotSupported
	}
	slot := [3]string{m.s.endpoint, m.s.bucket, m.s.rootPrefix}
	if _, ok := moverConditional.Load(slot); ok {
		return false, nil
	}
	// The random key cannot belong to anyone else, so removing it is safe even
	// when the first answer was lost.
	key := m.s.fullKey(".cloudrive-check-" + uuid.NewString())
	defer func() {
		clean, stop := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
		defer stop()
		_ = m.s.client.RemoveObject(clean, m.s.bucket, key, minio.RemoveObjectOptions{})
	}()
	if err = m.put(ctx, key, nil, minio.PutObjectOptions{}, true); err != nil {
		return false, moverS3Error(ctx, err)
	}
	second := m.put(ctx, key, nil, minio.PutObjectOptions{}, true)
	if second == nil {
		return false, ErrNotSupported
	}
	if minio.ToErrorResponse(second).StatusCode != http.StatusPreconditionFailed {
		return false, moverS3Error(ctx, second)
	}
	moverConditional.Store(slot, true)
	return false, nil
}

// put sends one checksummed request to a full key.
func (m moverS3) put(ctx context.Context, key string, data []byte, opts minio.PutObjectOptions, conditional bool) error {
	md, sha := md5.Sum(data), sha256.Sum256(data)
	opts.DisableContentSha256 = true // the hash below is signed instead
	if conditional {
		opts.SetMatchETagExcept("*")
	}
	_, err := m.core().PutObject(ctx, m.s.bucket, key, io.Reader(bytes.NewReader(data)), int64(len(data)), base64.StdEncoding.EncodeToString(md[:]), hex.EncodeToString(sha[:]), opts)
	return err
}

func itoa(n int64) string { return strconv.FormatInt(n, 10) }
