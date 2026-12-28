package connectors

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"net/url"
	"sync"
	"time"
)

const (
	parentTTL     = 3 * time.Minute
	parentLimit   = 64
	snapshotLimit = 320
)

type categoryFile struct {
	driveFile
	OwnedByMe *bool
	DriveID   string
	Shared    *bool
	restored  bool // Removed earlier in the same page of changes.
}

// Only the digest survives construction. A different vault payload or OAuth
// client must never inherit even private folders across registry rebuilds.
func categoryScope(r *Registry, a AccountInput, creds Credentials) [32]byte {
	raw, err := json.Marshal([]any{a.ID, a.Settings, creds, r.GoogleClientID, r.GoogleClientSecret})
	if err != nil {
		return [32]byte{}
	}
	return sha256.Sum256(raw)
}

type parentSnapshot struct {
	scope                  [32]byte
	epoch, root, watermark string
	until                  time.Time
	dirty                  bool // Marker only. Never carries folder metadata.
	parents                map[string]categoryFile
}

var snapshots = struct {
	sync.Mutex
	byAccount map[string]parentSnapshot
}{byAccount: make(map[string]parentSnapshot)}

func takeParents(account string) parentSnapshot {
	snapshots.Lock()
	defer snapshots.Unlock()
	prior := snapshots.byAccount[account]
	delete(snapshots.byAccount, account)
	return prior
}

func saveParents(account string, next parentSnapshot) {
	if !next.dirty && len(next.parents) == 0 {
		return
	}
	snapshots.Lock()
	defer snapshots.Unlock()
	now := time.Now()
	for id, s := range snapshots.byAccount {
		if !now.Before(s.until) {
			delete(snapshots.byAccount, id)
		}
	}
	if len(snapshots.byAccount) < snapshotLimit && now.Before(next.until) {
		snapshots.byAccount[account] = next
	}
}

type scopeKey struct{}

// WithCategoryScope fences cross-page folder reuse to the database epoch.
func WithCategoryScope(ctx context.Context, epoch string) context.Context {
	return context.WithValue(ctx, scopeKey{}, epoch)
}

type categoryLookup struct {
	ready chan struct{}
	file  categoryFile
	err   error
}

func (next *parentSnapshot) collect(cache map[string]*categoryLookup) {
	next.parents = make(map[string]categoryFile)
	for id, v := range cache {
		f := v.file
		if v.err == nil && f.ID == id && f.MimeType == folderMime && !f.Trashed && f.OwnedByMe != nil && *f.OwnedByMe && f.Shared != nil && !*f.Shared {
			next.parents[id] = f
			if len(next.parents) == parentLimit {
				break
			}
		}
	}

}

func unchangedParents(watermark string, read func(string, url.Values, any) error) (bool, error) {
	var changes struct {
		Changes                          []json.RawMessage
		NextPageToken, NewStartPageToken string
	}
	err := read("/changes", url.Values{
		"pageToken": {watermark}, "includeRemoved": {"true"}, "includeItemsFromAllDrives": {"true"},
		"pageSize": {"1"}, "fields": {"nextPageToken,newStartPageToken,changes(removed)"},
	}, &changes)
	// A missing validation endpoint says nothing about this folder.
	if errors.Is(err, ErrMissing) {
		return false, nil
	}
	return err == nil && len(changes.Changes) == 0 && changes.NextPageToken == "" && changes.NewStartPageToken != "", err
}
