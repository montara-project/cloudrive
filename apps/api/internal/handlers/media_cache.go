package handlers

import (
	"strings"
	"sync"
	"time"

	"cloudrive/api/internal/lib/connectors"
)

const (
	mediaCacheTTL = 10 * time.Minute
	mediaCacheMax = 1024
)

type mediaMeta struct {
	kind, id, etag string
	size           int64
	modified       time.Time
	expires        time.Time
}

// mismatch names the first identity field that differs from obj, or "".
func (m mediaMeta) mismatch(obj connectors.Object) string {
	switch {
	case obj.ID != m.id:
		return "range_id"
	case obj.Size != m.size:
		return "range_size"
	case obj.ETag != m.etag:
		return "range_etag"
	case !obj.LastModified.Equal(m.modified):
		return "range_modified"
	}
	return ""
}

// mediaCache remembers files whose magic bytes were already checked, so a
// seek needs no second provider request. It holds no file content.
type mediaCache struct {
	mu    sync.Mutex
	items map[string]mediaMeta
}

var mediaHeaders = &mediaCache{items: map[string]mediaMeta{}}

func (m *mediaCache) get(key string) (mediaMeta, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	meta, ok := m.items[key]
	return meta, ok && time.Now().Before(meta.expires)
}

func (m *mediaCache) put(key, kind string, obj connectors.Object) mediaMeta {
	now := time.Now()
	// Object strings may alias the request buffer, which Fiber reuses.
	meta := mediaMeta{kind: kind, id: strings.Clone(obj.ID), etag: strings.Clone(obj.ETag), size: obj.Size, modified: obj.LastModified, expires: now.Add(mediaCacheTTL)}
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.items) >= mediaCacheMax {
		for k, v := range m.items {
			if !now.Before(v.expires) {
				delete(m.items, k)
			}
		}
		// Still full of live entries: drop any one, it only costs a new check.
		for k := range m.items {
			if len(m.items) < mediaCacheMax {
				break
			}
			delete(m.items, k)
		}
	}
	m.items[key] = meta
	return meta
}

func (m *mediaCache) drop(key string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.items, key)
}
