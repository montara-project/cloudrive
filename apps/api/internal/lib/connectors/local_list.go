package connectors

import (
	"context"
	"errors"
	"io/fs"
	"path"
	"strings"
)

// Like SMB, list one directory at a time. Use the same opaque offset token,
// counting only visible entries. ReadDir returns entries in filename order.
func (c *localConnector) ListObjects(ctx context.Context, prefix, delimiter, token string, limit int) (ListPage, error) {
	root, err := c.open()
	if err != nil {
		return ListPage{}, err
	}
	defer root.Close()
	dir := "."
	if prefix != "" {
		dir = strings.TrimSuffix(prefix, "/")
		info, err := localInfo(root, dir)
		if errors.Is(err, ErrMissing) {
			return ListPage{}, nil
		}
		if err != nil {
			return ListPage{}, err
		}
		if !info.IsDir() {
			return ListPage{}, ErrInvalidPath
		}
	}
	offset := 0
	if token != "" {
		offset, err = decodeSMBListOffset(token)
		if err != nil {
			return ListPage{}, err
		}
	}
	if limit <= 0 {
		limit = 1000
	}
	entries, err := fs.ReadDir(root.FS(), dir)
	if err != nil {
		return ListPage{}, err
	}
	var page ListPage
	count := 0
	for _, entry := range entries {
		if err := ctx.Err(); err != nil {
			return ListPage{}, err
		}
		if !localPath(entry.Name()) || entry.Type()&fs.ModeSymlink != 0 {
			continue
		}
		key := path.Join(dir, entry.Name())
		info, err := root.Lstat(key)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return ListPage{}, err
		}
		if !info.IsDir() && !info.Mode().IsRegular() {
			continue
		}
		if count < offset {
			count++
			continue
		}
		if count-offset == limit {
			page.IsTruncated = true
			page.NextContinuationToken = encodeSMBListOffset(count)
			break
		}
		count++
		if info.IsDir() {
			page.CommonPrefixes = append(page.CommonPrefixes, key+"/")
		} else {
			page.Objects = append(page.Objects, localObject(key, info))
		}
	}
	return page, nil
}
