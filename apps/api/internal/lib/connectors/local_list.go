package connectors

import (
	"context"
	"errors"
	"io/fs"
	"path"
	"sort"
	"strings"
)

// Like SMB, list one directory at a time. Use the same opaque offset token,
// counting only visible entries. ReadDir returns entries in filename order.
func (c *localConnector) ListObjects(ctx context.Context, prefix, delimiter, token string, limit int) (ListPage, error) {
	return c.listObjects(ctx, prefix, token, limit, false)
}

func (c *localConnector) listObjects(ctx context.Context, prefix, token string, limit int, categories bool) (ListPage, error) {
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
	if !categories && token != "" {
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
	if categories {
		// Resume after the last name, avoiding repeated stats and offset
		// shifts if an earlier file disappears between requests.
		start := sort.Search(len(entries), func(i int) bool { return entries[i].Name() > token })
		entries = entries[start:]
		if len(entries) > limit {
			entries = entries[:limit]
			page.IsTruncated = true
			page.NextContinuationToken = entries[limit-1].Name()
		}
	}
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
