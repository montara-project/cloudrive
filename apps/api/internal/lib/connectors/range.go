package connectors

import (
	"context"
	"errors"
	"fmt"
	"io"
)

// RangeSource is a connector that finds a range without reading what is before it.
type RangeSource interface {
	GetObjectRange(ctx context.Context, key string, start, end, size int64) (io.ReadCloser, Object, error)
}

// ReadRange returns bytes start to end, both inclusive, of an object that has
// size bytes. A provider without range support is read from the beginning.
func ReadRange(ctx context.Context, conn Connector, key string, start, end, size int64) (io.ReadCloser, Object, error) {
	if start < 0 || end < start || end >= size {
		return nil, Object{}, ErrRangeNotSatisfiable
	}
	body, obj, err := nativeRange(ctx, conn, key, start, end, size)
	skip := int64(0)
	if errors.Is(err, ErrNotSupported) {
		// shortcut: Dropbox and OneDrive land here, so late ranges of large files
		// are slow. Give them a native range when that matters.
		body, obj, err = conn.GetObject(ctx, key)
		skip = start
	}
	if err != nil {
		return nil, Object{}, err
	}
	if obj.Size != size { // replaced since the caller looked
		body.Close()
		return nil, Object{}, ErrPoolUnavailable
	}
	if _, err := io.CopyN(io.Discard, body, skip); err != nil {
		body.Close()
		return nil, Object{}, fmt.Errorf("skip to range: %w", ErrPoolUnavailable)
	}
	return struct {
		io.Reader
		io.Closer
	}{io.LimitReader(body, end-start+1), body}, obj, nil
}

func nativeRange(ctx context.Context, conn Connector, key string, start, end, size int64) (io.ReadCloser, Object, error) {
	op := DriveOperation{Action: "download", Key: key, Range: fmt.Sprintf("bytes=%d-%d", start, end)}
	switch c := conn.(type) {
	case RangeSource:
		return c.GetObjectRange(ctx, key, start, end, size)
	case *s3Connector:
		return c.mediaRange(ctx, op)
	case *smbConnector:
		return c.mediaRange(ctx, op)
	case *localConnector:
		return c.Drive(ctx, op)
	case *gdriveConnector:
		client, err := c.client(ctx)
		if err != nil {
			return nil, Object{}, err
		}
		f, ok, err := c.resolve(ctx, client, key)
		if err == nil && !ok {
			err = ErrMissing
		}
		if err != nil {
			return nil, Object{}, err
		}
		return c.mediaRange(ctx, client, op, f)
	}
	return nil, Object{}, ErrNotSupported
}

// GetObjectRange keeps pool blobs hidden and the account's own range support.
func (g blobGuard) GetObjectRange(ctx context.Context, key string, start, end, size int64) (io.ReadCloser, Object, error) {
	if err := refuseBlob(key); err != nil {
		return nil, Object{}, err
	}
	return ReadRange(ctx, g.Connector, key, start, end, size)
}
