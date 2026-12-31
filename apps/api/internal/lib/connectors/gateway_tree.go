package connectors

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io/fs"
	"slices"
	"strings"
	"sync"
	"time"
)

const (
	treeBudget = 20 * time.Second // then a listing ends its page early
	treeKeep   = time.Minute      // how long a continued listing may reuse a folder
	treeDepth  = 100
	s3After    = "cloudrive-after:"
	afterKey   = "\x01" // ends a start chosen by the client; no key has it
)

// AfterToken is the continuation token of a listing that starts after key.
func AfterToken(conn Connector, key string) string {
	if g, ok := conn.(blobGuard); ok {
		conn = g.Connector
	}
	if _, ok := conn.(*s3Connector); ok {
		return s3After + key
	}
	// The suffix also suits pools, whose lists resume at the token itself.
	return base64.RawURLEncoding.EncodeToString([]byte(key + afterKey))
}

// treeName tells whether a key can address a file in a folder tree.
func treeName(key string) bool {
	for part := range strings.SplitSeq(key, "/") {
		if part == "" || part == "." || part == ".." || strings.Contains(part, "\x00") {
			return false
		}
	}
	return true
}

type treeEntry struct {
	Object // the key of a folder ends in "/"
	folder bool
}

// read returns a whole folder in key order, or an error. A short list would
// look like deleted files to sync clients.
func (t gatewayTree) read(ctx context.Context, dir string) ([]treeEntry, error) {
	var out []treeEntry
	for token := ""; ; {
		var page ListPage
		var err error
		switch c := t.Connector.(type) {
		case *gdriveConnector:
			page, err = c.ListObjects(ctx, dir, "/", token, 1000)
		case *dropboxConnector:
			page, err = c.folderPage(ctx, dir, token, 1000, true)
		default:
			page, err = CategoryObjects(ctx, c, dir, token, 1000)
		}
		if dir != "" && token == "" && (errors.Is(err, ErrMissing) || errors.Is(err, fs.ErrNotExist)) {
			return nil, nil
		}
		if errors.Is(err, ErrMissing) { // the account's root, or a folder that vanished halfway
			err = ErrPoolUnavailable
		}
		if err != nil {
			return nil, fmt.Errorf("list folder %q: %w", dir, err)
		}
		for _, o := range page.Objects {
			// Google Docs and shortcuts have no bytes to download.
			if treeName(strings.TrimPrefix(o.Key, dir)) && !strings.Contains(strings.TrimPrefix(o.Key, dir), "/") && !googleOnly(o.ContentType) {
				out = append(out, treeEntry{Object: o})
			}
		}
		for _, p := range page.CommonPrefixes {
			name := strings.TrimSuffix(strings.TrimPrefix(p, dir), "/")
			if treeName(name) && !strings.Contains(name, "/") {
				out = append(out, treeEntry{Object: Object{Key: p}, folder: true})
			}
		}
		if !page.IsTruncated {
			break
		}
		if page.NextContinuationToken == "" || page.NextContinuationToken == token {
			return nil, errors.New("invalid continuation token from provider")
		}
		token = page.NextContinuationToken
	}
	slices.SortStableFunc(out, func(a, b treeEntry) int { return strings.Compare(a.Key, b.Key) })
	return t.untwin(out)
}

// untwin handles equal names, which only Google allows. One file is listed and
// reading it reports the conflict. Two folders cannot be told apart by path.
func (t gatewayTree) untwin(entries []treeEntry) ([]treeEntry, error) {
	out := entries[:0]
	for _, e := range entries {
		if len(out) == 0 || out[len(out)-1].Key != e.Key {
			out = append(out, e)
			continue
		}
		if e.folder {
			return nil, fmt.Errorf("two folders named %q: %w", e.Key, ErrAmbiguousPath)
		}
		if c, ok := t.Connector.(*gdriveConnector); ok {
			c.forget(e.Key)
		}
	}
	return out, nil
}

// treeWalk visits a folder tree in key order, starting after a key.
// shortcut: reads folders one by one; read siblings in parallel if too slow.
type treeWalk struct {
	t             gatewayTree
	prefix, after string
	start         string
	grouped       bool
	max           int
	until         time.Time
	page          ListPage
}

// ListObjects lists the tree below prefix in key order, like S3.
func (t gatewayTree) ListObjects(ctx context.Context, prefix, delimiter, token string, maxKeys int) (ListPage, error) {
	if delimiter != "" && delimiter != "/" {
		return ListPage{}, ErrNotSupported
	}
	after, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil {
		return ListPage{}, ErrInvalidPath
	}
	if maxKeys <= 0 || maxKeys > 1000 {
		maxKeys = 1000
	}
	base := prefix[:strings.LastIndex(prefix, "/")+1]
	if base != "" && !treeName(strings.TrimSuffix(base, "/")) {
		return ListPage{}, nil // no such key can exist
	}
	t.expirePaths()
	w := treeWalk{t: t, prefix: prefix, after: string(after), start: string(after), grouped: delimiter == "/", max: maxKeys, until: time.Now().Add(treeBudget)}
	if err := w.visit(ctx, base, 0); err != nil {
		return ListPage{}, err
	}
	return w.page, nil
}

func (w *treeWalk) visit(ctx context.Context, dir string, depth int) error {
	if depth > treeDepth {
		return ErrNotSupported
	}
	entries, ok := []treeEntry(nil), false
	// Any other folder in the cache is from an earlier listing and may be old.
	if strings.HasPrefix(w.start, dir) && w.start != "" && !strings.HasSuffix(w.start, afterKey) {
		entries, ok = w.t.reg.folders.get(w.t.Connector, dir)
	}
	if !ok {
		var err error
		if entries, err = w.t.read(ctx, dir); err != nil {
			return err
		}
	}
	cut := func() error {
		w.page.IsTruncated = true
		w.page.NextContinuationToken = base64.RawURLEncoding.EncodeToString([]byte(w.after))
		w.t.reg.folders.put(w.t.Connector, dir, entries)
		return nil
	}
	for _, e := range entries {
		inside := strings.HasPrefix(e.Key, w.prefix)
		if e.folder && !w.grouped {
			if !inside && !strings.HasPrefix(w.prefix, e.Key) || e.Key <= w.after && !strings.HasPrefix(w.after, e.Key) {
				continue
			}
			if w.after != w.start && time.Now().After(w.until) {
				return cut()
			}
			if err := w.visit(ctx, e.Key, depth+1); err != nil {
				return err
			}
			if w.page.IsTruncated {
				return cut()
			}
			w.after = max(w.after, e.Key+"\xff") // after every key in this folder
			continue
		}
		if !inside || e.Key <= w.after {
			continue
		}
		if len(w.page.Objects)+len(w.page.CommonPrefixes) == w.max {
			return cut()
		}
		w.after = e.Key
		if e.folder {
			w.page.CommonPrefixes = append(w.page.CommonPrefixes, e.Key)
		} else {
			w.page.Objects = append(w.page.Objects, tagged(e.Object))
		}
	}
	return nil
}

// folderCache holds the folders on the way to the end of a page, so the next
// page does not read them again. A new listing never uses it.
type folderCache struct {
	mu    sync.Mutex
	items map[folderKey]folderItem
}

type folderKey struct {
	conn Connector // one per account and generation, see Registry.For
	dir  string
}

type folderItem struct {
	entries []treeEntry
	at      time.Time
}

func (c *folderCache) get(conn Connector, dir string) ([]treeEntry, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	item, ok := c.items[folderKey{conn, dir}]
	if !ok || time.Since(item.at) > treeKeep {
		return nil, false
	}
	return item.entries, true
}

func (c *folderCache) put(conn Connector, dir string, entries []treeEntry) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for key, item := range c.items {
		if time.Since(item.at) > treeKeep {
			delete(c.items, key)
		}
	}
	if c.items == nil || len(c.items) >= 256 {
		c.items = map[folderKey]folderItem{}
	}
	c.items[folderKey{conn, dir}] = folderItem{entries, time.Now()}
}
