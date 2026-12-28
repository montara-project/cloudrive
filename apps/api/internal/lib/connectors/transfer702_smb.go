package connectors

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"io"
	"os"
	"time"

	smb2 "github.com/cloudsoda/go-smb2"
)

// Share.Rename replaces existing files. Stage privately instead and publish
// with FILE_CREATE only. Once publication starts, cancellation must not
// interrupt a write to the visible name. The source stays on cancellation.
func stageTransfer702(ctx context.Context, dir string, body io.Reader, size int64, publish func(context.Context, *os.File) error) error {
	if dir != "" {
		if err := os.MkdirAll(dir, 0700); err != nil {
			return err
		}
	}
	tmp, err := os.CreateTemp(dir, ".cloudrive-transfer-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	if _, err = io.CopyN(tmp, body, size); err != nil {
		return err
	}
	if _, err = tmp.Seek(0, io.SeekStart); err != nil {
		return err
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	commit, stop := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Minute)
	defer stop()
	if err = publish(commit, tmp); err != nil {
		return err
	}
	return ctx.Err()
}

func (d *smbConnector) transferUpload(ctx context.Context, key string, body io.Reader, size int64, check func() error) error {
	name, err := d.fullKey(key)
	if err != nil {
		return err
	}
	return stageTransfer702(ctx, d.stagingDir, body, size, func(commit context.Context, tmp *os.File) error {
		m, e := d.dial(commit)
		if e != nil {
			return e
		}
		defer m.close()
		if e = check(); e != nil {
			return e
		}
		f, e := m.share.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0644)
		if errors.Is(e, os.ErrExist) {
			return ErrCollision
		}
		if e != nil {
			return e
		}
		initial, statErr := f.Stat()
		written, writeErr := io.CopyN(f, tmp, size)
		closeErr := f.Close()
		if writeErr == nil {
			return closeErr
		}
		// Use a new session on transport failure. Never blindly Remove(name):
		// a different client could have replaced it after the handle closed.
		if statErr == nil && written < size {
			cleanup, stop := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
			defer stop()
			d.cleanupTransfer702(cleanup, name, tmp, initial, written)
		}
		return writeErr
	})
}

func smbCreated702(info os.FileInfo) time.Time {
	if stat, ok := info.(*smb2.FileStat); ok {
		return stat.CreationTime
	}
	return time.Time{}
}

func sameSMB702(initial, current os.FileInfo, written int64) bool {
	a, ok := initial.(*smb2.FileStat)
	b, valid := current.(*smb2.FileStat)
	return ok && valid && b.Mode().IsRegular() && !a.CreationTime.IsZero() && a.CreationTime.Equal(b.CreationTime) && b.Size() == written
}
func (d *smbConnector) cleanupTransfer702(ctx context.Context, name string, tmp *os.File, initial os.FileInfo, written int64) {
	m, err := d.dial(ctx)
	if err != nil {
		return
	}
	defer m.close()
	info, err := m.share.Lstat(name)
	if err != nil || !sameSMB702(initial, info, written) {
		return
	}
	file, err := m.share.Open(name)
	if err != nil {
		return
	}
	expected, actual := sha256.New(), sha256.New()
	n, e := io.Copy(actual, io.LimitReader(file, written+1))
	if file.Close() != nil || e != nil || n != written {
		return
	}
	if _, e = io.CopyN(expected, io.NewSectionReader(tmp, 0, written), written); e != nil || !bytes.Equal(expected.Sum(nil), actual.Sum(nil)) {
		return
	}
	now, e := m.share.Lstat(name)
	if e == nil && sameSMB702(initial, now, written) && info.ModTime().Equal(now.ModTime()) {
		_ = m.share.Remove(name)
	}
}
