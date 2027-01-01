package connectors

import (
	"bytes"
	"context"
	"crypto/md5"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"os"
	"path"
	"strings"

	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
)

// DriveTransfer is reconstructed from the leased row on each request.
// Session is a provider credential. Only persist it encrypted.
type DriveTransfer struct {
	Key, MIME, Session string
	Size, Sent         int64
	Parts              []CompletedPart
}

func DriveChunkMinimum(editor DriveEditor) int64 {
	switch editor.(type) {
	case *gdriveConnector:
		return 256 << 10
	case *s3Connector:
		return 5 << 20
	case *localConnector:
		return 1
	}
	return 0
}

func (u *DriveTransfer) Start(ctx context.Context, editor DriveEditor) error {
	switch c := editor.(type) {
	case *gdriveConnector:
		fresh := &gdriveConnector{rootFolder: c.rootFolder, tokenSrc: c.tokenSrc, paths: map[string]driveFile{}}
		client, err := fresh.client(ctx)
		if err != nil {
			return err
		}
		parent := c.rootFolder
		if dir := pathDir(u.Key); dir != "" {
			f, ok, err := fresh.resolve(ctx, client, dir)
			if err != nil {
				return err
			}
			if !ok || f.MimeType != folderMime {
				return ErrMissing
			}
			parent = f.ID
		}
		if file, found, err := fresh.lookup(ctx, client, u.Key, parent); err != nil {
			return err
		} else if found {
			if file.MimeType != "" && !strings.HasPrefix(file.MimeType, "application/vnd.google-apps.") {
				return ErrReplaceable
			}
			return ErrCollision
		}
		id, err := c.PoolUploadID(ctx)
		if err != nil {
			return err
		}
		u.Session, err = c.PoolUploadStart(ctx, PoolUploadSpec{FileID: id, FolderID: parent, Name: baseName(u.Key), MimeType: u.MIME, Size: u.Size})
		return err
	case *s3Connector:
		if dir := pathDir(u.Key); dir != "" {
			page, err := c.ListObjects(ctx, dir+"/", "", "", 1)
			if err != nil {
				return err
			}
			if len(page.Objects) == 0 && len(page.CommonPrefixes) == 0 {
				return ErrMissing
			}
		}
		if err := c.driveNameAvailable(ctx, u.Key); err != nil {
			return err
		}
		if c.b2Drive != nil && u.Size <= 8<<20 {
			u.Session = "single"
			return nil
		}
		info, err := c.CreateMultipartUpload(ctx, u.Key, u.MIME)
		u.Session = info.UploadID
		return err
	case *localConnector:
		root, err := c.open()
		if err != nil {
			return err
		}
		defer root.Close()
		if info, err := localInfo(root, u.Key); err == nil {
			if info.Mode().IsRegular() {
				return ErrReplaceable
			}
			return ErrCollision
		} else if !errors.Is(err, ErrMissing) {
			return err
		}
		if dir := path.Dir(u.Key); dir != "." {
			info, err := localInfo(root, dir)
			if err != nil || !info.IsDir() {
				return ErrMissing
			}
		}
		u.Session = localTempPrefix + uuid.NewString()
		f, err := root.OpenFile(u.Session, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			return err
		}
		return f.Close()
	}
	return ErrNotSupported
}

func (c *s3Connector) driveNameAvailable(ctx context.Context, key string) error {
	_, err := c.StatObject(ctx, key)
	if err == nil {
		return ErrCollision
	}
	resp := minio.ToErrorResponse(err)
	if resp.StatusCode == 404 && (c.b2Drive == nil || resp.Code == "NoSuchKey" && resp.RequestID != "") {
		return nil
	}
	return err
}

func (u *DriveTransfer) Stop(ctx context.Context, editor DriveEditor) error {
	if u.Session == "" {
		return nil
	}
	switch c := editor.(type) {
	case *gdriveConnector:
		return c.PoolUploadStop(ctx, u.Session)
	case *s3Connector:
		if c.b2Drive != nil && u.Size <= 8<<20 {
			return nil
		}
		err := c.AbortMultipartUpload(ctx, u.Key, u.Session)
		if minio.ToErrorResponse(err).Code == "NoSuchUpload" {
			return nil
		}
		return err
	case *localConnector:
		root, err := c.open()
		if err != nil {
			return err
		}
		defer root.Close()
		err = root.Remove(u.Session)
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	return ErrNotSupported
}

func (u *DriveTransfer) Send(ctx context.Context, editor DriveEditor, data []byte) error {
	n := int64(len(data))
	final := u.Sent+n == u.Size
	switch c := editor.(type) {
	case *gdriveConnector:
		p, err := c.PoolUploadSend(ctx, u.Session, u.Sent, u.Size, data)
		if err != nil {
			return err
		}
		u.Sent = p.Offset
		if p.Done {
			c.mu.Lock()
			clear(c.paths)
			c.mu.Unlock()
		}
		return nil
	case *s3Connector:
		if c.b2Drive != nil && u.Size <= 8<<20 {
			if !final {
				return ErrInvalidPath
			}
			if err := c.uploadB2(ctx, DriveOperation{Key: u.Key, Size: n, ContentType: u.MIME, Body: bytes.NewReader(data), UploadProgress: func() {}}); err != nil {
				return err
			}
			break
		}
		number := len(u.Parts) + 1
		if number > 10000 || !final && (number == 10000 || n < 5<<20) {
			return ErrInvalidPath
		}
		md, sha := md5.Sum(data), sha256.Sum256(data)
		tag, err := c.uploadPart(ctx, u.Key, u.Session, number, bytes.NewReader(data), n, minio.PutObjectPartOptions{
			Md5Base64: base64.StdEncoding.EncodeToString(md[:]), Sha256Hex: hex.EncodeToString(sha[:]), DisableContentSha256: true,
		})
		if err != nil {
			return err
		}
		if tag == "" {
			return ErrPoolUploadUnclear
		}
		u.Parts = append(u.Parts, CompletedPart{PartNumber: number, ETag: tag})
		if final {
			slot := [2]string{c.bucket, c.fullKey(u.Key)}
			if _, busy := b2Reservations.LoadOrStore(slot, struct{}{}); busy {
				return ErrCollision
			}
			defer b2Reservations.Delete(slot)
			if err := c.driveNameAvailable(ctx, u.Key); err != nil {
				return err
			}
			opts := minio.PutObjectOptions{}
			if c.b2Drive == nil {
				opts.SetMatchETagExcept("*")
			}
			if _, err := c.completeParts(ctx, u.Key, u.Session, u.Parts, opts); err != nil {
				if minio.ToErrorResponse(err).StatusCode == 412 {
					return ErrCollision
				}
				return err
			}
		}
	case *localConnector:
		if err := u.writeLocal(ctx, c, data, final); err != nil {
			return err
		}
	default:
		return ErrNotSupported
	}
	u.Sent += n
	return nil
}

func (u *DriveTransfer) writeLocal(ctx context.Context, c *localConnector, data []byte, final bool) error {
	root, err := c.open()
	if err != nil {
		return err
	}
	defer root.Close()
	info, err := root.Lstat(u.Session)
	if err != nil || !info.Mode().IsRegular() || info.Size() < u.Sent {
		return ErrDenied
	}
	f, err := root.OpenFile(u.Session, os.O_WRONLY, 0)
	if err != nil {
		return err
	}
	defer f.Close()
	current, err := f.Stat()
	if err != nil || !os.SameFile(info, current) {
		return ErrDenied
	}
	// A failed database update can leave unacknowledged bytes on disk.
	if err = f.Truncate(u.Sent); err != nil {
		return err
	}
	if _, err = f.WriteAt(data, u.Sent); err != nil {
		return err
	}
	if err = f.Sync(); err != nil || !final {
		return err
	}
	localEdit.Lock()
	defer localEdit.Unlock()
	if err = ctx.Err(); err != nil {
		return err
	}
	if _, err = localInfo(root, u.Key); err == nil {
		return ErrCollision
	} else if !errors.Is(err, ErrMissing) {
		return err
	}
	staged, err := root.Lstat(u.Session)
	if err != nil || !os.SameFile(staged, current) {
		return ErrDenied
	}
	return root.Rename(u.Session, u.Key)
}
