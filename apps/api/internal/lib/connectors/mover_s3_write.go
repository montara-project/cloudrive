package connectors

import (
	"bytes"
	"context"
	"crypto/md5"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"maps"
	"strings"
	"time"

	"github.com/minio/minio-go/v7"
)

const moverMaxPart = 64 << 20 // bounds memory, so one file is at most 625 GB

func moverPartSize(size int64) int64 {
	const mib = 1 << 20
	return max(moverChunk, (size/9999+mib)/mib*mib)
}

// own returns this transfer's object at key, nil when the key is free, or a
// collision when someone else uses it.
func (m moverS3) own(ctx context.Context, key, tag string) (*moverStat, string, error) {
	n, version, err := m.head(ctx, key)
	switch {
	case errors.Is(err, ErrMissing):
		return nil, "", nil
	case err != nil:
		return nil, "", err
	case moverTag(n.put.UserMetadata) != tag:
		return nil, "", ErrCollision
	}
	return &n, version, nil
}

// settle runs after a write to a versioned bucket. If another writer created
// the key after the last check, its data is now an older version. Remove only
// the version this transfer just created, so theirs is current again.
func (m moverS3) settle(ctx context.Context, key, version string) error {
	if version == "" || version == "null" {
		return ErrTransferChanged
	}
	full, found := m.s.fullKey(key), false
	list, stop := context.WithCancel(ctx)
	defer stop()
	for v := range m.s.client.ListObjectsIter(list, m.s.bucket, minio.ListObjectsOptions{Prefix: full, Recursive: true, WithVersions: true}) {
		if v.Err != nil {
			return moverS3Error(ctx, v.Err)
		}
		if v.Key != full {
			break // versions of one key are adjacent, newest first
		}
		if !found {
			if v.VersionID != version {
				return ErrTransferChanged
			}
			found = true
			continue
		}
		if v.IsDeleteMarker {
			return nil
		}
		if err := m.s.client.RemoveObject(ctx, m.s.bucket, full, minio.RemoveObjectOptions{VersionID: version}); err != nil {
			return ErrTransferChanged
		}
		return ErrCollision
	}
	if !found {
		return errMoverUnavailable
	}
	return nil
}

func (m moverS3) child(ctx context.Context, ref MoverRef, name string) (string, error) {
	parent, err := m.stat(ctx, ref)
	if err != nil {
		return "", err
	}
	if !parent.Folder {
		return "", ErrMissing
	}
	key := name
	if ref.Key != "" {
		key = ref.Key + "/" + name
	}
	if len(m.s.fullKey(key)) > 1023 { // one byte for a folder's slash
		return "", ErrTransferLimit
	}
	return key, nil
}

func (m moverS3) folder(ctx context.Context, ref MoverRef, name, tag string) (MoverNode, error) {
	key, err := m.child(ctx, ref, name)
	if err != nil {
		return MoverNode{}, err
	}
	if _, _, err = m.head(ctx, key); err == nil {
		return MoverNode{}, ErrCollision
	} else if !errors.Is(err, ErrMissing) {
		return MoverNode{}, err
	}
	marker, version, err := m.own(ctx, key+"/", tag)
	if err != nil {
		return MoverNode{}, err
	}
	if marker == nil {
		if ok, err := m.populated(ctx, key); err != nil {
			return MoverNode{}, err
		} else if ok {
			return MoverNode{}, ErrCollision
		}
	}
	versioned, err := m.guard(ctx)
	if err != nil {
		return MoverNode{}, err
	}
	if marker == nil {
		failed := m.put(ctx, m.s.fullKey(key+"/"), nil, minio.PutObjectOptions{ContentType: "application/x-directory", UserMetadata: map[string]string{moverS3Tag: tag}}, m.s.b2Drive == nil)
		if marker, version, err = m.own(ctx, key+"/", tag); err != nil {
			return MoverNode{}, err
		}
		if marker == nil {
			return MoverNode{}, moverUnsettled(ctx, failed)
		}
	}
	// MinIO keeps no versions of folder markers. They are empty, so there is
	// nothing to put back.
	if versioned && version != "" && version != "null" {
		if err = m.settle(ctx, key+"/", version); err != nil {
			return MoverNode{}, err
		}
	}
	n := moverPrefix(key)
	n.MoveBlocked, err = m.blocked(ctx)
	return n.MoverNode, err
}

// moverUnsettled reports a write whose object is not there. A conflict then
// was a concurrent request, which is worth another attempt.
func moverUnsettled(ctx context.Context, err error) error {
	err = moverS3Error(ctx, err)
	if err == nil || errors.Is(err, ErrCollision) || errors.Is(err, ErrMissing) {
		return errMoverUnavailable
	}
	return err
}

func (m moverS3) write(ctx context.Context, f *MoverFile, n moverStat, s *moverStream) (MoverNode, error) {
	fail := func(err error) (MoverNode, error) { return MoverNode{}, err }
	key, err := m.child(ctx, f.Parent, f.Name)
	if err != nil {
		return fail(err)
	}
	if moverPartSize(n.Size) > moverMaxPart {
		return fail(ErrTransferLimit)
	}
	cp, err := f.checkpoint()
	if err != nil {
		return fail(err)
	}
	done, version, err := m.own(ctx, key, f.Key)
	if err != nil {
		return fail(err)
	}
	if err = f.Authorize(ctx); err != nil {
		return fail(err)
	}
	versioned, err := m.guard(ctx)
	if err != nil {
		return fail(err)
	}
	if done == nil {
		if ok, err := m.populated(ctx, key); err != nil {
			return fail(err)
		} else if ok {
			return fail(ErrCollision)
		}
		opts := n.put
		opts.UserMetadata = map[string]string{}
		maps.Copy(opts.UserMetadata, n.put.UserMetadata)
		for k := range opts.UserMetadata {
			if strings.EqualFold(k, moverS3Tag) {
				delete(opts.UserMetadata, k)
			}
		}
		opts.UserMetadata[moverS3Tag] = f.Key
		var failed error
		if n.Size <= moverChunk {
			failed, err = m.single(ctx, f, n, s, key, opts)
		} else {
			failed, err = m.multipart(ctx, f, &cp, n, s, key, opts)
		}
		if err != nil {
			return fail(err)
		}
		// The object itself settles a lost answer.
		if done, version, err = m.own(ctx, key, f.Key); err != nil {
			return fail(err)
		}
		if done == nil {
			return fail(moverUnsettled(ctx, failed))
		}
	}
	if versioned {
		if err = m.settle(ctx, key, version); err != nil {
			return fail(err)
		}
	}
	if err = s.seek(n.Size); err != nil {
		return fail(err)
	}
	s.mark(&cp)
	cp.UploadID = ""
	if err = f.save(ctx, cp, n.Size); err != nil {
		return fail(err)
	}
	if done.Size != n.Size {
		return fail(ErrTransferChanged)
	}
	if done.etag != cp.Sum { // multipart or encrypted: read the stored bytes
		back := &moverStream{ctx: ctx, f: f, src: m, n: *done, hash: md5.New()}
		err = back.seek(done.Size)
		back.close()
		if err != nil {
			return fail(err)
		}
		if back.sum() != cp.Sum {
			return fail(ErrTransferChanged)
		}
	}
	now, err := m.stat(ctx, MoverRef{Key: key})
	if err != nil {
		return fail(err)
	}
	if now.Version != done.Version || moverTag(now.put.UserMetadata) != f.Key {
		return fail(ErrTransferChanged)
	}
	return now.MoverNode, nil
}

// free is the last look before a write that B2 cannot make conditional.
func (m moverS3) free(ctx context.Context, f *MoverFile, key string) error {
	if err := f.Authorize(ctx); err != nil {
		return err
	}
	if m.s.b2Drive == nil {
		return nil
	}
	if _, _, err := m.head(ctx, key); errors.Is(err, ErrMissing) {
		return nil
	} else if err != nil {
		return err
	}
	return ErrCollision
}

// single and multipart return the provider's answer first: the caller checks
// the object before it believes a failure. The second error is final.
func (m moverS3) single(ctx context.Context, f *MoverFile, n moverStat, s *moverStream, key string, opts minio.PutObjectOptions) (error, error) {
	data := make([]byte, n.Size)
	if err := s.seek(0); err != nil {
		return nil, err
	}
	if err := s.read(data); err != nil {
		return nil, err
	}
	if err := m.free(ctx, f, key); err != nil {
		return nil, err
	}
	call, cancel := context.WithTimeout(ctx, 10*time.Minute)
	defer cancel()
	err := m.put(call, m.s.fullKey(key), data, opts, m.s.b2Drive == nil)
	return err, ctx.Err()
}

func (m moverS3) parts(ctx context.Context, key, upload string, size int64) (parts []minio.CompletePart, err error) {
	part, marker := moverPartSize(size), 0
	for {
		page, err := m.core().ListObjectParts(ctx, m.s.bucket, m.s.fullKey(key), upload, marker, 1000)
		if err != nil {
			return nil, moverS3Error(ctx, err)
		}
		for _, p := range page.ObjectParts {
			want := min(part, size-int64(len(parts))*part)
			if p.PartNumber != len(parts)+1 || want <= 0 || p.Size != want {
				return parts, nil // send this part and the rest again
			}
			parts = append(parts, minio.CompletePart{PartNumber: p.PartNumber, ETag: strings.Trim(p.ETag, `"`)})
		}
		if !page.IsTruncated || page.NextPartNumberMarker <= marker {
			return parts, nil
		}
		marker = page.NextPartNumberMarker
	}
}

func (m moverS3) multipart(ctx context.Context, f *MoverFile, cp *moverCheckpoint, n moverStat, s *moverStream, key string, opts minio.PutObjectOptions) (error, error) {
	full, core, part := m.s.fullKey(key), m.core(), moverPartSize(n.Size)
	var parts []minio.CompletePart
	var err error
	if cp.UploadID != "" {
		if parts, err = m.parts(ctx, key, cp.UploadID, n.Size); errors.Is(err, ErrMissing) {
			cp.UploadID = "" // expired; the key is still free
		} else if err != nil {
			return nil, err
		}
	}
	if cp.UploadID == "" {
		if err = f.Authorize(ctx); err != nil {
			return nil, err
		}
		if cp.UploadID, err = core.NewMultipartUpload(ctx, m.s.bucket, full, opts); err != nil || cp.UploadID == "" {
			return nil, moverUnsettled(ctx, err)
		}
		if err = f.save(ctx, *cp, 0); err != nil {
			return nil, err
		}
	}
	buf := make([]byte, part)
	for offset := int64(len(parts)) * part; offset < n.Size; offset += part {
		if err = s.seek(offset); err != nil {
			return nil, err
		}
		chunk := buf[:min(part, n.Size-offset)]
		if err = s.read(chunk); err != nil {
			return nil, err
		}
		if err = f.Authorize(ctx); err != nil {
			return nil, err
		}
		md, sha := md5.Sum(chunk), sha256.Sum256(chunk)
		call, cancel := context.WithTimeout(ctx, 10*time.Minute)
		sent, err := core.PutObjectPart(call, m.s.bucket, full, cp.UploadID, len(parts)+1, bytes.NewReader(chunk), int64(len(chunk)), minio.PutObjectPartOptions{
			Md5Base64: base64.StdEncoding.EncodeToString(md[:]), Sha256Hex: hex.EncodeToString(sha[:]), DisableContentSha256: true,
		})
		cancel()
		if err != nil || sent.ETag == "" {
			return nil, moverUnsettled(ctx, err)
		}
		parts = append(parts, minio.CompletePart{PartNumber: len(parts) + 1, ETag: strings.Trim(sent.ETag, `"`)})
		s.mark(cp)
		if err = f.save(ctx, *cp, s.pos); err != nil {
			return nil, err
		}
	}
	if err = m.free(ctx, f, key); err != nil {
		return nil, err
	}
	finish := minio.PutObjectOptions{}
	if m.s.b2Drive == nil {
		finish.SetMatchETagExcept("*")
	}
	_, err = core.CompleteMultipartUpload(ctx, m.s.bucket, full, cp.UploadID, parts, finish)
	return err, ctx.Err()
}

func (m moverS3) abandon(ctx context.Context, f *MoverFile, cp moverCheckpoint) error {
	if cp.UploadID == "" {
		return nil
	}
	key := f.Name
	if f.Parent.Key != "" {
		key = f.Parent.Key + "/" + key
	}
	err := moverS3Error(ctx, m.core().AbortMultipartUpload(ctx, m.s.bucket, m.s.fullKey(key), cp.UploadID))
	if errors.Is(err, ErrMissing) {
		return nil
	}
	return err
}
