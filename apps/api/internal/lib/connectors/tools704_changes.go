package connectors

import (
	"errors"
	"net/url"
	"sync"
	"time"
	"weak"

	"github.com/google/uuid"
)

// Keep Google's cursor private. A client sees only an opaque cache generation.
// Concurrent tabs share one bounded poll per connector and configured root.
type poll704 struct {
	mu                 sync.Mutex
	next               time.Time
	cursor, generation string
	lastErr            error
}
type key704 struct {
	conn weak.Pointer[gdriveConnector]
	root string
}

var polls704 = struct {
	sync.Mutex
	entries map[key704]*poll704
}{entries: map[key704]*poll704{}}

func pollFor704(k key704) *poll704 {
	polls704.Lock()
	defer polls704.Unlock()
	if p := polls704.entries[k]; p != nil {
		return p
	}
	if len(polls704.entries) >= 1024 {
		for old := range polls704.entries {
			delete(polls704.entries, old)
			break
		}
	}
	p := &poll704{}
	polls704.entries[k] = p
	return p
}
func (c *gdriveConnector) toolsChanges(s *toolSession, root string) (any, error) {
	p := pollFor704(key704{weak.Make(c), root})
	p.mu.Lock()
	defer p.mu.Unlock()
	if time.Now().After(p.next) {
		p.next = time.Now().Add(30 * time.Second)
		p.lastErr = p.advance(s, c)
		if p.lastErr != nil {
			p.next = time.Now().Add(time.Minute)
		}
	}
	if p.lastErr != nil {
		return nil, p.lastErr
	}
	return map[string]string{"generation": p.generation}, nil
}
func (p *poll704) advance(s *toolSession, c *gdriveConnector) error {
	if p.cursor == "" {
		var start struct{ StartPageToken string }
		if err := s.read("/changes/startPageToken", url.Values{"fields": {"startPageToken"}, "supportsAllDrives": {"true"}}, &start); err != nil {
			return err
		}
		if start.StartPageToken == "" {
			return ErrMissing
		}
		p.cursor = start.StartPageToken
		c.clear704()
		p.generation = uuid.NewString()
		return nil
	}
	for range 4 {
		var page struct {
			NextPageToken, NewStartPageToken string
			Changes                          []struct{}
		}
		err := s.read("/changes", url.Values{"pageToken": {p.cursor}, "spaces": {"drive"}, "pageSize": {"100"}, "includeRemoved": {"true"}, "supportsAllDrives": {"true"}, "includeItemsFromAllDrives": {"true"}, "fields": {"nextPageToken,newStartPageToken,changes(removed)"}}, &page)
		if errors.Is(err, ErrInvalidPath) {
			p.cursor = ""
		}
		if err != nil {
			return err
		}
		if len(page.Changes) > 0 {
			c.clear704()
			p.generation = uuid.NewString()
		}
		if page.NextPageToken == "" {
			if page.NewStartPageToken == "" {
				return ErrMissing
			}
			p.cursor = page.NewStartPageToken
			break
		}
		if page.NextPageToken == p.cursor {
			return ErrInvalidPath
		}
		p.cursor = page.NextPageToken
	}
	return nil
}
