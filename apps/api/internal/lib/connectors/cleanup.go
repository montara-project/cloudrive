package connectors

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"time"
)

var (
	ErrCleanupChanged = errors.New("file changed since it was reviewed")
	ErrCleanupState   = errors.New("file is not in the required trash state")
	ErrFolderNotEmpty = errors.New("folder is not empty")
	ErrShortcutValid  = errors.New("shortcut still opens")
	ErrParentTrashed  = errors.New("parent folder is in the trash")
	// ErrUnconfirmed means the request may or may not have taken effect.
	ErrUnconfirmed = errors.New("provider did not confirm the change")
)

const cleanupFields = "id,name,mimeType,size,quotaBytesUsed,md5Checksum,sha256Checksum,parents,createdTime,modifiedTime,ownedByMe,shared,trashed,explicitlyTrashed,driveId,shortcutDetails(targetId)"

// CleanupFile is one item the account owns. Quota is what it costs the owner,
// including kept revisions. Version digests everything a reviewer relied on.
type CleanupFile struct {
	ID         string    `json:"id"`
	Name       string    `json:"name"`
	MimeType   string    `json:"mime_type"`
	Size       *int64    `json:"size_bytes"`
	Quota      int64     `json:"quota_bytes"`
	MD5        string    `json:"md5"`
	SHA256     string    `json:"sha256"`
	ParentID   string    `json:"parent_id"`
	TargetID   string    `json:"target_id"`
	CreatedAt  time.Time `json:"created_at"`
	ModifiedAt time.Time `json:"modified_at"`
	Shared     bool      `json:"shared"`
	Trashed    bool      `json:"trashed"`
	Explicit   bool      `json:"explicitly_trashed"`
	Version    string    `json:"version"`
}

func (f CleanupFile) Folder() bool   { return f.MimeType == folderMime }
func (f CleanupFile) Shortcut() bool { return f.MimeType == shortcutMime }

type CleanupPage struct {
	Files        []CleanupFile
	RootID, Next string
	Partial      bool
}

// CleanupChange names one reviewed file. Authorize runs after all provider
// checks, directly before the write.
type CleanupChange struct {
	Action, ID, Version string
	Authorize           func(context.Context) error
}

type CleanupSource interface {
	CleanupPage(ctx context.Context, token string) (CleanupPage, error)
	CleanupInspect(ctx context.Context, id string) (CleanupFile, error)
	// CleanupBroken returns why a shortcut no longer opens, or "".
	CleanupBroken(ctx context.Context, id string) (string, error)
	CleanupEmpty(ctx context.Context, id string) (bool, error)
	CleanupChange(ctx context.Context, op CleanupChange) (CleanupFile, error)
}

type cleanupFile struct {
	ID, Name, MimeType          string
	Size                        *int64 `json:",string"`
	QuotaBytesUsed              int64  `json:",string"`
	MD5Checksum, SHA256Checksum string
	Parents                     []string
	CreatedTime, ModifiedTime   time.Time
	OwnedByMe, Shared           bool
	Trashed                     *bool
	ExplicitlyTrashed           bool
	DriveID                     string
	ShortcutDetails             struct{ TargetID string }
	Capabilities                struct{ CanTrash, CanUntrash, CanDelete, CanListChildren bool }
}

// usable rejects answers too incomplete to base a decision on.
func (f cleanupFile) usable() bool {
	return googleReadID.MatchString(f.ID) && f.MimeType != "" && f.Trashed != nil && f.OwnedByMe && f.DriveID == "" && len(f.Parents) <= 1 && !f.ModifiedTime.IsZero()
}

func (f cleanupFile) item() CleanupFile {
	out := CleanupFile{ID: f.ID, Name: f.Name, MimeType: f.MimeType, Size: f.Size, Quota: max(f.QuotaBytesUsed, 0), MD5: f.MD5Checksum, SHA256: f.SHA256Checksum,
		TargetID: f.ShortcutDetails.TargetID, CreatedAt: f.CreatedTime, ModifiedAt: f.ModifiedTime, Shared: f.Shared, Trashed: *f.Trashed, Explicit: f.ExplicitlyTrashed}
	if len(f.Parents) == 1 {
		out.ParentID = f.Parents[0]
	}
	raw, _ := json.Marshal([]any{out.ID, out.Name, out.MimeType, out.Size, out.MD5, out.SHA256, out.ParentID, out.TargetID, out.ModifiedAt.UTC(), out.Shared, out.Trashed, out.Explicit})
	sum := sha256.Sum256(raw)
	out.Version = hex.EncodeToString(sum[:16])
	return out
}

type cleanupSession struct {
	*gdriveConnector
	ctx    context.Context
	client *http.Client
	keys   *keyedTransport
	root   string
}

func (c *gdriveConnector) cleanup(ctx context.Context) (*cleanupSession, error) {
	client, err := c.client(ctx)
	if err != nil {
		return nil, err
	}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	keys := &keyedTransport{client.Transport, map[string]string{}}
	client.Transport = keys
	s := &cleanupSession{c, ctx, client, keys, ""}
	s.root, err = c.metadataRoot(ctx, client)
	return s, err
}

func (s *cleanupSession) get(id string) (cleanupFile, error) {
	var f cleanupFile
	if !googleReadID.MatchString(id) || id == "root" || id == s.root {
		return f, ErrInvalidPath
	}
	q := url.Values{"fields": {cleanupFields + ",capabilities(canTrash,canUntrash,canDelete,canListChildren)"}}
	if err := s.categoryRead(s.ctx, s.client, "/files/"+id, q, &f); err != nil {
		return f, err
	}
	if f.ID != id || f.Trashed == nil {
		return f, ErrMissing
	}
	if !f.usable() {
		return f, ErrDenied
	}
	return f, s.scope(f)
}

// scope proves that a file is below a configured root folder. A full-drive
// account has no restriction beyond ownership, which also admits orphans.
func (s *cleanupSession) scope(f cleanupFile) error {
	if s.rootFolder == "root" {
		return nil
	}
	parents := f.Parents
	seen := []string{f.ID}
	for len(parents) == 1 && len(seen) <= 100 {
		id := parents[0]
		if id == s.root {
			return nil
		}
		if !googleReadID.MatchString(id) || slices.Contains(seen, id) {
			return ErrDenied
		}
		seen = append(seen, id)
		var folder driveFile
		if err := s.categoryRead(s.ctx, s.client, "/files/"+id, url.Values{"fields": {"id,mimeType,parents"}}, &folder); err != nil {
			return err
		}
		if folder.ID != id || folder.MimeType != folderMime {
			return ErrDenied
		}
		parents = folder.Parents
	}
	return ErrDenied
}

func (c *gdriveConnector) CleanupPage(ctx context.Context, token string) (CleanupPage, error) {
	s, err := c.cleanup(ctx)
	if err != nil {
		return CleanupPage{}, err
	}
	q := url.Values{"q": {"'me' in owners"}, "corpora": {"user"}, "pageSize": {"1000"}, "fields": {"nextPageToken,incompleteSearch,files(" + cleanupFields + ")"}}
	if token != "" {
		q.Set("pageToken", token)
	}
	var result struct {
		Files            []cleanupFile
		NextPageToken    string
		IncompleteSearch bool
	}
	if err := s.categoryRead(ctx, s.client, "/files", q, &result); err != nil {
		return CleanupPage{}, err
	}
	if token != "" && result.NextPageToken == token {
		return CleanupPage{}, ErrCategoryCursor
	}
	page := CleanupPage{RootID: s.root, Next: result.NextPageToken, Partial: result.IncompleteSearch}
	for _, f := range result.Files {
		if f.ID == s.root {
			continue
		}
		if !f.usable() {
			page.Partial = true
			continue
		}
		if !IsVirtualBlob(f.Name) {
			page.Files = append(page.Files, f.item())
		}
	}
	return page, nil
}

func (c *gdriveConnector) CleanupInspect(ctx context.Context, id string) (CleanupFile, error) {
	s, err := c.cleanup(ctx)
	if err != nil {
		return CleanupFile{}, err
	}
	f, err := s.get(id)
	if err != nil {
		return CleanupFile{}, err
	}
	return f.item(), nil
}

func (c *gdriveConnector) CleanupBroken(ctx context.Context, id string) (string, error) {
	s, err := c.cleanup(ctx)
	if err != nil {
		return "", err
	}
	if _, err = s.get(id); err != nil {
		return "", err
	}
	return s.broken(id)
}

func (s *cleanupSession) broken(id string) (string, error) {
	// Without the resource key a working link-shared target looks missing.
	var link driveFile
	if err := s.categoryRead(s.ctx, s.client, "/files/"+id, url.Values{"fields": {"id,mimeType,shortcutDetails(targetId,targetResourceKey)"}}, &link); err != nil {
		return "", err
	}
	target := link.ShortcutDetails
	if link.ID != id || link.MimeType != shortcutMime || !googleReadID.MatchString(target.TargetID) {
		return "", ErrInvalidPath
	}
	if target.TargetResourceKey != "" {
		s.keys.keys[target.TargetID] = target.TargetResourceKey
	}
	var f struct {
		ID      string
		Trashed *bool
	}
	err := s.categoryRead(s.ctx, s.client, "/files/"+target.TargetID, url.Values{"fields": {"id,trashed"}}, &f)
	switch {
	case errors.Is(err, ErrMissing):
		return "target_missing", nil
	case err != nil:
		return "", err
	case f.ID != target.TargetID || f.Trashed == nil:
		return "", ErrInvalidPath
	case *f.Trashed:
		return "target_trashed", nil
	}
	return "", nil
}

func (c *gdriveConnector) CleanupEmpty(ctx context.Context, id string) (bool, error) {
	s, err := c.cleanup(ctx)
	if err != nil {
		return false, err
	}
	f, err := s.get(id)
	if err != nil || !f.item().Folder() {
		return false, err
	}
	return s.empty(f)
}

// empty counts children in the trash too: they would lose their folder. A
// folder that cannot be listed is unknown, never empty.
func (s *cleanupSession) empty(f cleanupFile) (bool, error) {
	if !f.Capabilities.CanListChildren {
		return false, ErrDenied
	}
	var result struct {
		Files            []struct{ ID string }
		NextPageToken    string
		IncompleteSearch bool
	}
	err := s.categoryRead(s.ctx, s.client, "/files", url.Values{"q": {driveQuote(f.ID) + " in parents"}, "pageSize": {"1"}, "supportsAllDrives": {"true"}, "includeItemsFromAllDrives": {"true"},
		"fields": {"nextPageToken,incompleteSearch,files(id)"}}, &result)
	return err == nil && len(result.Files) == 0 && result.NextPageToken == "" && !result.IncompleteSearch, err
}

// CleanupChange never touches a file that differs from the reviewed one. Drive
// v3 has no conditional writes, so the checks run right before the write.
func (c *gdriveConnector) CleanupChange(ctx context.Context, op CleanupChange) (CleanupFile, error) {
	c.edit.Lock()
	defer c.edit.Unlock()
	defer func() { c.mu.Lock(); clear(c.paths); c.mu.Unlock() }()
	s, err := c.cleanup(ctx)
	if err != nil {
		return CleanupFile{}, err
	}
	live, err := s.get(op.ID)
	if err != nil {
		return CleanupFile{}, err
	}
	f := live.item()
	if IsVirtualBlob(f.Name) {
		return f, ErrVirtualBlob
	}
	// An upload into this folder is in flight, or its folder is still unknown.
	for _, r := range c.uploads {
		if r.parent == "" || r.parent == f.ID || r.ids[f.ID] {
			return f, ErrCollision
		}
	}
	if f.Version != op.Version {
		return f, ErrCleanupChanged
	}
	allowed := false
	switch op.Action {
	case "trash":
		if f.Trashed {
			return f, ErrCleanupState
		}
		allowed = live.Capabilities.CanTrash
		if f.Folder() {
			if ok, err := s.empty(live); err != nil {
				return f, err
			} else if !ok {
				return f, ErrFolderNotEmpty
			}
		}
		if f.Shortcut() {
			if reason, err := s.broken(f.ID); err != nil {
				return f, err
			} else if reason == "" {
				return f, ErrShortcutValid
			}
		}
	case "restore":
		if !f.Trashed {
			return f, ErrCleanupState
		}
		if !f.Explicit {
			return f, ErrParentTrashed
		}
		allowed = live.Capabilities.CanUntrash
		if f.ParentID != "" {
			fresh := &gdriveConnector{paths: map[string]driveFile{}}
			if _, found, err := fresh.lookup(ctx, s.client, f.Name, f.ParentID); errors.Is(err, ErrAmbiguousPath) || found {
				return f, ErrCollision
			} else if err != nil {
				return f, err
			}
		}
	case "delete":
		if !f.Trashed {
			return f, ErrCleanupState
		}
		if !f.Explicit {
			return f, ErrParentTrashed
		}
		// Deleting a folder also deletes contents nobody reviewed.
		allowed = live.Capabilities.CanDelete && !f.Folder()
	default:
		return f, ErrNotSupported
	}
	if !allowed || op.Authorize == nil {
		return f, ErrDenied
	}
	if err := op.Authorize(ctx); err != nil {
		return f, err
	}
	if op.Action == "delete" {
		err = s.remove(f.ID)
	} else {
		err = c.patchDrive(ctx, s.client, f.ID, op.Action, url.Values{"fields": {"id"}}, map[string]any{"trashed": op.Action == "trash"})
	}
	if errors.Is(err, ErrDenied) || errors.Is(err, ErrGoogleQuota) {
		return f, err
	}
	// Report what Google now shows, not what was asked for. This also settles
	// a write whose answer was lost.
	check, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	s.ctx = check
	after, readErr := s.get(f.ID)
	if op.Action == "delete" {
		if errors.Is(readErr, ErrMissing) {
			return f, nil
		}
		return f, ErrUnconfirmed
	}
	if readErr != nil {
		return f, ErrUnconfirmed
	}
	if *after.Trashed == (op.Action == "trash") {
		return after.item(), nil
	}
	if op.Action == "restore" && err == nil {
		return after.item(), ErrParentTrashed
	}
	return after.item(), ErrUnconfirmed
}

func (s *cleanupSession) remove(id string) error {
	req, err := http.NewRequestWithContext(s.ctx, http.MethodDelete, driveAPI+"/files/"+id, nil)
	if err != nil {
		return err
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return s.driveError(resp, "delete")
	}
	return nil
}

// GoogleRoot returns the configured root folder ID, or "root".
func GoogleRoot(settings json.RawMessage) (string, error) { return googleRoot(settings) }
