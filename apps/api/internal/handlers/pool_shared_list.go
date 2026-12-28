package handlers

import (
	"context"
	"encoding/base64"
	"errors"
	"slices"
	"strings"

	"cloudrive/api/internal/lib/connectors"
)

// sharedWalk visits a folder tree in key order, starting after a key. That
// needs no stored cursor, and folders before the key are not read.
//
// shortcut: each page lists its folders again. Use the pool index if folders
// with thousands of files are listed often.
type sharedWalk struct {
	p             *sharedPool
	srcs          sharedMembers
	prefix, after string
	grouped       bool
	max           int
	page          connectors.ListPage
}

func (p *sharedPool) ListObjects(ctx context.Context, prefix, delimiter, token string, maxKeys int) (connectors.ListPage, error) {
	if delimiter != "" && delimiter != "/" {
		return connectors.ListPage{}, connectors.ErrNotSupported
	}
	after, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil {
		return connectors.ListPage{}, connectors.ErrInvalidPath
	}
	if maxKeys <= 0 || maxKeys > 1000 {
		maxKeys = 1000
	}
	base := prefix[:strings.LastIndex(prefix, "/")+1]
	var dirs []string
	if base != "" {
		if dirs, _, err = sharedKey(base); err != nil {
			return connectors.ListPage{}, nil // no such key can exist
		}
	}
	root, srcs, err := p.open(ctx)
	if err != nil {
		return connectors.ListPage{}, err
	}
	folder, err := p.folder(ctx, root, srcs, dirs)
	if errors.Is(err, connectors.ErrMissing) {
		return connectors.ListPage{}, nil
	}
	if err != nil {
		return connectors.ListPage{}, err
	}
	w := sharedWalk{p: p, srcs: srcs, prefix: prefix, after: string(after), grouped: delimiter == "/", max: maxKeys}
	if err := w.visit(ctx, folder, base, len(dirs)); err != nil {
		return connectors.ListPage{}, err
	}
	return w.page, nil
}

// full closes the page when it cannot take one more entry.
func (w *sharedWalk) full() bool {
	if len(w.page.Objects)+len(w.page.CommonPrefixes) < w.max {
		return false
	}
	w.page.IsTruncated = true
	w.page.NextContinuationToken = base64.RawURLEncoding.EncodeToString([]byte(w.after))
	return true
}

func (w *sharedWalk) visit(ctx context.Context, folder, base string, depth int) error {
	if depth > 45 {
		return connectors.ErrNotSupported
	}
	files, err := w.p.union(w.srcs, func(s sharedSource) ([]connectors.PoolFile, error) {
		l := listPoolFolder(ctx, s.list, folder)
		if l.err == nil && l.partial { // a short list would look like deleted files
			l.err = connectors.ErrPoolUnavailable
		}
		return l.items, l.err
	})
	if err != nil {
		return err
	}
	groups, err := w.p.versions(ctx, files)
	if err != nil {
		return err
	}
	type entry struct {
		key  string
		file connectors.PoolFile
	}
	var entries []entry
	for name, v := range groups {
		// Drive allows names that no key can express.
		if _, _, err := sharedKey(name); err != nil || strings.Contains(name, "/") {
			continue
		}
		for _, f := range v.seen {
			key := base + name
			if f.Folder {
				key += "/"
			}
			entries = append(entries, entry{key, f})
		}
	}
	slices.SortFunc(entries, func(a, b entry) int { return strings.Compare(a.key, b.key) })
	for i, e := range entries {
		twin := i > 0 && entries[i-1].key == e.key
		inside := strings.HasPrefix(e.key, w.prefix)
		if e.file.Folder && !w.grouped {
			if !inside && !strings.HasPrefix(w.prefix, e.key) || e.key <= w.after && !strings.HasPrefix(w.after, e.key) {
				continue
			}
			if twin {
				return connectors.ErrAmbiguousPath
			}
			if err := w.visit(ctx, e.file.ID, e.key, depth+1); err != nil || w.page.IsTruncated {
				return err
			}
			continue
		}
		if twin || !inside || e.key <= w.after {
			continue
		}
		if w.full() {
			return nil
		}
		w.after = e.key
		if e.file.Folder {
			w.page.CommonPrefixes = append(w.page.CommonPrefixes, e.key)
		} else {
			w.page.Objects = append(w.page.Objects, sharedObject(e.key, e.file))
		}
	}
	return nil
}
