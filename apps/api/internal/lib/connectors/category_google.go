package connectors

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"golang.org/x/oauth2"
)

// GoogleCategoryPage carries a changes watermark across the initial files
// listing. A removed change may not include its type or any parent details.
type GoogleCategoryPage struct {
	MetadataPage
	DrivesChanged                      bool
	RemovedDrives                      []string
	Watermark                          string
	Removed, Ancestors, ChangedFolders []string
	// Folders below the user's root that paths on this page depend on.
	Folders map[string]CategoryFolder
	// Rescan asks for a full listing without discarding the current index.
	Rescan bool
}

type GoogleCategorySource interface {
	CategoryGoogle(context.Context, string, string, bool) (GoogleCategoryPage, error)
}

var ErrCategoryCursor = errors.New("expired category continuation")

var ErrGoogleAccountDenied = fmt.Errorf("Google account authorization: %w", ErrDenied)

func (c *gdriveConnector) categoryRead(ctx context.Context, client *http.Client, endpoint string, q url.Values, v any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, driveAPI+endpoint+"?"+q.Encode(), nil)
	if err != nil {
		return err
	}
	resp, err := client.Do(req)
	if err != nil {
		var oauthErr *oauth2.RetrieveError
		if errors.As(err, &oauthErr) && oauthErr.ErrorCode == "invalid_grant" {
			return ErrGoogleAccountDenied
		}
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		if q.Has("pageToken") && (resp.StatusCode == 400 || resp.StatusCode == 410) {
			return ErrCategoryCursor
		}
		if resp.StatusCode == http.StatusUnauthorized {
			return ErrGoogleAccountDenied
		}
		err := c.driveError(resp, "category")
		if errors.Is(err, ErrGoogleQuota) {
			return errors.Join(err, ErrCategoryQuota)
		}
		return err
	}
	return json.NewDecoder(resp.Body).Decode(v)
}

func (c *gdriveConnector) CategoryGoogle(ctx context.Context, token, watermark string, delta bool) (GoogleCategoryPage, error) {
	page, err := c.categoryGoogle(ctx, "", token, watermark, delta)
	if err != nil {
		return GoogleCategoryPage{}, err
	}
	return page, nil
}

func (c *gdriveConnector) categoryGoogle(ctx context.Context, driveID, token, watermark string, delta bool) (GoogleCategoryPage, error) {
	var page GoogleCategoryPage
	client, err := c.client(ctx)
	if err != nil {
		return page, err
	}
	// Share the request budget across all parent walks on this page.
	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	pace := time.NewTicker(50 * time.Millisecond)
	defer pace.Stop()
	read := func(endpoint string, q url.Values, v any) error {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-pace.C:
		}
		q.Set("supportsAllDrives", "true")
		if driveID != "" {
			q.Set("driveId", driveID)
		}
		return c.categoryRead(ctx, client, endpoint, q, v)
	}
	folder := func(id string) (categoryFile, error) {
		var f categoryFile
		if !googleReadID.MatchString(id) {
			return f, ErrInvalidPath
		}
		err := read("/files/"+url.PathEscape(id), url.Values{"fields": {"id,name,mimeType,parents,trashed,ownedByMe,shared,sharedWithMeTime,capabilities(canListChildren)"}}, &f)
		return f, err
	}
	epoch, _ := ctx.Value(scopeKey{}).(string)
	var prior parentSnapshot
	var root categoryFile
	root.ID = driveID
	openRoot := func() error {
		root, err = folder(c.rootFolder)
		if errors.Is(err, ErrMissing) {
			return ErrDenied
		}
		if err != nil {
			return err
		}
		if root.ID == "" || !root.listable() || (c.rootFolder != "root" && root.ID != c.rootFolder) {
			return ErrDenied
		}
		return nil
	}
	// My Drive itself cannot be revoked separately from the account. Skip
	// its lookup when the change window turns out to be empty.
	lazy := delta && c.rootFolder == "root"
	if driveID == "" {
		prior = takeParents(c.accountID)
		if !lazy {
			if err := openRoot(); err != nil {
				return page, err
			}
		}
	}
	files, err := page.fetchGoogle(read, root.ID, driveID, c.rootFolder == "root", token, watermark, delta)
	if err != nil {
		return page, err
	}
	watermark = page.Watermark
	if driveID != "" {
		page.addDriveFiles(files, driveID, delta)
		return page, nil
	}
	if lazy && len(files) > 0 {
		if err := openRoot(); err != nil {
			return GoogleCategoryPage{}, err
		}
		if files[root.ID].Trashed {
			return GoogleCategoryPage{}, ErrDenied
		}
	}
	members, _ := ctx.Value(categoryDrivesKey{}).(map[string]bool)
	// Only one consumer can take the previous page. Failed pages,
	// fresh scans, delta events and changed scopes discard that snapshot.
	var reuse sync.Once
	var reuseErr error
	var clean bool
	var unreachable, invalid, shortcuts int
	sameScan := epoch != "" && prior.epoch == epoch && !delta && token != "" &&
		prior.scope == c.categoryScope && prior.root == root.ID && prior.watermark == watermark &&
		time.Now().Before(prior.until)
	dirty := sameScan && prior.dirty
	canReuse := sameScan && !prior.dirty
	// Coalesce both hits and failures within a page.
	var mu sync.Mutex
	cache := map[string]*categoryLookup{}
	parent := func(id string) (categoryFile, error) {
		mu.Lock()
		if v := cache[id]; v != nil {
			mu.Unlock()
			<-v.ready
			return v.file, v.err
		}
		v := &categoryLookup{ready: make(chan struct{})}
		cache[id] = v
		mu.Unlock()
		defer close(v.ready)
		if cached, ok := prior.parents[id]; ok && canReuse {
			reuse.Do(func() {
				// A folder can move even when the child is unchanged.
				// Require a complete, empty change window before reuse.
				clean, reuseErr = unchangedParents(watermark, read)
				dirty = reuseErr == nil && !clean
			})
			if reuseErr != nil {
				v.err = reuseErr
				return categoryFile{}, v.err
			}
			if clean && time.Now().Before(prior.until) {
				v.file = cached
				return cached, nil
			}
		}
		v.file, v.err = folder(id)
		if allowed := v.file.Capabilities.CanListChildren; v.err == nil && allowed != nil && !*allowed {
			v.err = ErrDenied
		}
		// Only a plain parent denial is equivalent to a missing parent.
		// Account authorization errors wrap ErrDenied and must propagate.
		if c.rootFolder == "root" && v.err == ErrDenied {
			v.err = ErrMissing
		}
		return v.file, v.err
	}
	if delta && len(files) > 0 {
		if err := page.expandFolders(ctx, files, root.ID, func(id string) (driveFile, error) {
			p, err := parent(id)
			return p.driveFile, err
		}, read); err != nil {
			return GoogleCategoryPage{}, err
		}
	}
	var wg sync.WaitGroup
	slots := make(chan struct{}, 6)
	for _, f := range files {
		if c.rootFolder == "root" && members[f.DriveID] {
			if delta {
				mu.Lock()
				page.Removed = append(page.Removed, f.ID)
				mu.Unlock()
			}
			continue
		}
		if f.ID == root.ID {
			continue
		}
		select {
		case slots <- struct{}{}:
		case <-ctx.Done():
			wg.Wait()
			return GoogleCategoryPage{}, context.Cause(ctx)
		}
		wg.Go(func() {
			defer func() { <-slots }()
			var ancestors, verified []string
			var prefix string
			var linked bool
			var source string
			shared := f.sharedWithMe()
			var err error
			if !f.Trashed && f.MimeType != shortcutMime {
				if f.DriveID != "" && c.rootFolder == "root" {
					ancestors = append(ancestors, f.Parents...)
				} else {
					prefix, linked, err = metadataPrefix(f.driveFile, root.ID, func(id string) (driveFile, error) {
						ancestors = append(ancestors, id)
						p, e := parent(id)
						shared = shared || p.sharedWithMe()
						if e == nil && (p.ID != id || p.MimeType != folderMime) {
							e = ErrInvalidPath
						}
						if e == nil && !p.Trashed {
							verified = append(verified, id)
						}
						return p.driveFile, e
					})
				}
				// A valid file may be visible without access to its parents.
				// Never infer sharing from a transient lookup failure.
				if linked {
					source = "my_drive"
				} else if c.rootFolder == "root" && (err == nil || err == ErrMissing) {
					source = "unlinked"
					if shared {
						source = "shared_with_me"
					}
				}

				if err != nil && !errors.Is(err, ErrMissing) && !errors.Is(err, ErrInvalidPath) {
					cancel(err)
					return
				}
			}
			mu.Lock()
			defer mu.Unlock()
			switch {
			case source == "":
				switch {
				case f.MimeType == shortcutMime:
					shortcuts++
				case errors.Is(err, ErrInvalidPath):
					invalid++
				default:
					unreachable++
				}
				if delta {
					page.Removed = append(page.Removed, f.ID)
				}
			case f.MimeType == folderMime:
				page.ChangedFolders = append(page.ChangedFolders, f.ID)
			default:
				page.Ancestors = append(page.Ancestors, ancestors...)
				item := f.categoryItem(prefix, source)
				item.Ancestors = verified
				page.Items = append(page.Items, item)
			}
		})
	}
	wg.Wait()
	if err := context.Cause(ctx); err != nil {
		return GoogleCategoryPage{}, err
	}
	page.recordFolders(cache)
	if !delta {
		if len(page.Items) == 0 && page.Next != "" {
			slog.Info("Drive category page advanced without eligible files", "listed", len(files), "unreachable", unreachable, "invalid", invalid, "shortcuts", shortcuts, "partial", page.Partial)
		}
		if epoch != "" && (dirty || !page.Partial) && page.Next != "" && c.accountID != "" && c.categoryScope != [32]byte{} {
			next := parentSnapshot{epoch: epoch, scope: c.categoryScope, root: root.ID, watermark: watermark, until: time.Now().Add(parentTTL)}
			// A nonempty change window cannot become clean at the same
			// watermark. Renew only the marker while this scan progresses.
			if dirty {
				next.dirty = true
			} else {
				if clean {
					next.until = prior.until
				}
				next.collect(cache)
			}
			saveParents(c.accountID, next)
		}
	}
	return page, nil
}

// fetchGoogle opens a changes window before the first list and preserves
// that watermark until all pages in this corpus have been processed.
func (page *GoogleCategoryPage) fetchGoogle(read func(string, url.Values, any) error, rootID, driveID string, fullRoot bool, token, watermark string, delta bool) (map[string]categoryFile, error) {
	if watermark == "" {
		if delta || token != "" {
			return nil, ErrCategoryCursor
		}
		var start struct{ StartPageToken string }
		if err := read("/changes/startPageToken", url.Values{}, &start); err != nil {
			return nil, err
		}
		if start.StartPageToken == "" {
			return nil, ErrInvalidPath
		}
		watermark = start.StartPageToken
	}
	page.Watermark = watermark
	params := url.Values{"pageSize": {"24"}, "includeItemsFromAllDrives": {"true"}}
	if driveID != "" {
		params.Set("pageSize", "100")
	}
	files := map[string]categoryFile{}
	if delta {
		params.Set("pageToken", watermark)
		params.Set("includeRemoved", "true")
		params.Set("fields", "nextPageToken,newStartPageToken,changes(changeType,driveId,fileId,removed,file("+folderFields+"))")
		var changes struct {
			NextPageToken, NewStartPageToken string
			Changes                          []struct {
				ChangeType, DriveID, FileID string
				Removed                     bool
				File                        categoryFile
			}
		}
		if err := read("/changes", params, &changes); err != nil {
			return nil, err
		}
		page.Next = changes.NextPageToken
		page.Watermark = changes.NewStartPageToken
		if page.Next != "" {
			if page.Next == watermark {
				return nil, ErrCategoryCursor
			}
			page.Watermark = page.Next
		}
		if page.Watermark == "" {
			return nil, ErrCategoryCursor
		}
		for _, ch := range changes.Changes {
			if ch.ChangeType == "drive" || (ch.FileID == "" && ch.DriveID != "") {
				if !googleReadID.MatchString(ch.DriveID) {
					return nil, ErrInvalidPath
				}
				if driveID != "" && ch.DriveID == driveID && ch.Removed {
					return nil, ErrDenied
				}
				if driveID == "" && fullRoot {
					page.DrivesChanged = true
					if ch.Removed {
						page.RemovedDrives = append(page.RemovedDrives, ch.DriveID)
					}
				}
				continue
			}
			if ch.FileID == "" {
				return nil, ErrInvalidPath
			}
			if ch.FileID == rootID && (ch.Removed || ch.File.Trashed) {
				return nil, ErrDenied
			}
			if ch.Removed {
				files[ch.FileID] = categoryFile{driveFile: driveFile{ID: ch.FileID, Trashed: true}}
				continue
			}
			if ch.File.ID != ch.FileID || ch.File.MimeType == "" {
				return nil, ErrInvalidPath
			}
			if ch.File.DriveID == "" {
				ch.File.DriveID = ch.DriveID
			}
			prior := files[ch.FileID]
			ch.File.restored = prior.Trashed || prior.restored
			files[ch.FileID] = ch.File
		}
	} else {
		cursor := ""
		if driveID != "" {
			params.Set("corpora", "drive")
			cursor = "drive-v1:" + driveID + ":"
		} else {
			params.Set("corpora", "user")
			if fullRoot {
				cursor = "user-v2:"
			}
		}
		// Never splice a continuation across corpora or query versions.
		if token != "" {
			raw, ok := strings.CutPrefix(token, cursor)
			if !ok || raw == "" {
				return nil, ErrCategoryCursor
			}
			token = raw
		}
		params.Set("fields", "nextPageToken,incompleteSearch,files("+categoryFields+")")
		params.Set("q", "trashed = false and mimeType != "+driveQuote(folderMime))
		if token != "" {
			params.Set("pageToken", token)
		}
		var result struct {
			Files            []categoryFile
			NextPageToken    string
			IncompleteSearch bool
		}
		if err := read("/files", params, &result); err != nil {
			return nil, err
		}
		if result.NextPageToken != "" && result.NextPageToken == token {
			return nil, ErrCategoryCursor
		}
		page.Next = result.NextPageToken
		if page.Next != "" {
			page.Next = cursor + page.Next
		}
		page.Partial = result.IncompleteSearch
		for _, f := range result.Files {
			if f.ID == "" || f.MimeType == "" || f.Name == "" {
				page.Partial = true
				continue
			}
			files[f.ID] = f
		}
	}

	return files, nil
}
