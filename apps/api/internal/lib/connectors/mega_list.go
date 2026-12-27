package connectors

import (
	"context"
	"sort"
	"strconv"
	"strings"

	mega "github.com/t3rm1n4l/go-mega"
)

// A slash delimiter lists a directory. A flat listing also visits descendants
// for Recent files and S3. Stop walking as soon as we find one extra entry.
func (c *megaConnector) ListObjects(ctx context.Context, prefix, delimiter, token string, limit int) (ListPage, error) {
	if delimiter != "" && delimiter != "/" {
		return ListPage{}, ErrNotSupported
	}
	if prefix != "" && !megaPath(strings.TrimSuffix(prefix, "/")) {
		return ListPage{}, ErrInvalidPath
	}
	offset := 0
	if token != "" {
		var err error
		offset, err = strconv.Atoi(token)
		if err != nil || offset < 0 {
			return ListPage{}, ErrInvalidPath
		}
	}
	if limit <= 0 {
		limit = 1000
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	m, err := c.session(ctx)
	if err != nil {
		return ListPage{}, c.safe(err)
	}
	base := prefix[:strings.LastIndexByte(prefix, '/')+1]
	dir, err := c.folder(m, strings.TrimSuffix(base, "/"))
	if err == ErrMissing {
		return ListPage{}, nil
	}
	if err != nil {
		return ListPage{}, c.safe(err)
	}
	var page ListPage
	seen := 0
	var walk func(*mega.Node, string) error
	walk = func(parent *mega.Node, path string) error {
		children, err := m.FS.GetChildren(parent)
		if err != nil {
			return err
		}
		// Do not reorder the SDK's internal children slice.
		type entry struct {
			obj    Object
			node   *mega.Node
			folder bool
		}
		entries := make([]entry, 0, len(children))
		for _, child := range children {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			name := child.GetName()
			if !megaPath(name) || strings.Contains(name, "/") {
				continue
			}
			key := path + name
			if !strings.HasPrefix(key, prefix) {
				continue
			}
			folder := child.GetType() == mega.FOLDER
			if folder {
				key += "/"
			} else if child.GetType() != mega.FILE {
				continue
			}
			entries = append(entries, entry{megaObject(child, key), child, folder})
		}
		sort.Slice(entries, func(i, j int) bool {
			if entries[i].obj.Key == entries[j].obj.Key {
				return entries[i].obj.ID < entries[j].obj.ID
			}
			return entries[i].obj.Key < entries[j].obj.Key
		})
		for _, e := range entries {
			if e.folder && delimiter == "" {
				if err := walk(e.node, e.obj.Key); err != nil {
					return err
				}
				if page.IsTruncated {
					return nil
				}
				continue
			}
			if seen < offset {
				seen++
				continue
			}
			if seen-offset == limit {
				page.IsTruncated = true
				page.NextContinuationToken = strconv.Itoa(seen)
				return nil
			}
			if e.folder {
				page.CommonPrefixes = append(page.CommonPrefixes, e.obj.Key)
				page.FolderObjects = append(page.FolderObjects, e.obj)
			} else {
				page.Objects = append(page.Objects, e.obj)
			}
			seen++
		}
		return nil
	}
	if err := walk(dir, base); err != nil {
		return ListPage{}, c.safe(err)
	}
	return page, nil
}
