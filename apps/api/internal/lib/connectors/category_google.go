package connectors

import (
	"context"
	"encoding/json"
	"errors"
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
	Watermark                          string
	Removed, Ancestors, ChangedFolders []string
}

type GoogleCategorySource interface {
	CategoryGoogle(context.Context, string, string, bool) (GoogleCategoryPage, error)
}

var ErrCategoryCursor = errors.New("expired category continuation")

func (c *gdriveConnector) CategoryGoogle(ctx context.Context, token, watermark string, delta bool) (GoogleCategoryPage, error) {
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
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, driveAPI+endpoint+"?"+q.Encode(), nil)
		if err != nil {
			return err
		}
		resp, err := client.Do(req)
		if err != nil {
			var oauthErr *oauth2.RetrieveError
			if errors.As(err, &oauthErr) && oauthErr.ErrorCode == "invalid_grant" {
				return ErrDenied
			}
			return err
		}
		defer resp.Body.Close()
		if resp.StatusCode >= 300 {
			if q.Has("pageToken") && (resp.StatusCode == 400 || resp.StatusCode == 410) {
				return ErrCategoryCursor
			}
			return c.driveError(resp, "category")
		}
		return json.NewDecoder(resp.Body).Decode(v)
	}
	folder := func(id string) (categoryFolder, error) {
		var f categoryFolder
		if !googleReadID.MatchString(id) {
			return f, ErrInvalidPath
		}
		err := read("/files/"+url.PathEscape(id), url.Values{"fields": {"id,name,mimeType,parents,trashed,ownedByMe,shared,capabilities(canListChildren)"}}, &f)
		return f, err
	}
	epoch, _ := ctx.Value(scopeKey{}).(string)
	prior := takeParents(c.accountID)
	root, err := folder(c.rootFolder)
	if errors.Is(err, ErrMissing) {
		return page, ErrDenied
	}
	if err != nil {
		return page, err
	}
	if root.ID == "" || root.Trashed || root.MimeType != folderMime || (c.rootFolder != "root" && root.ID != c.rootFolder) || (root.Capabilities.CanListChildren != nil && !*root.Capabilities.CanListChildren) {
		return page, ErrDenied
	}
	if watermark == "" {
		if delta || token != "" {
			return page, ErrCategoryCursor
		}
		var start struct{ StartPageToken string }
		if err := read("/changes/startPageToken", url.Values{}, &start); err != nil {
			return page, err
		}
		if start.StartPageToken == "" {
			return page, ErrInvalidPath
		}
		watermark = start.StartPageToken
	}
	page.Watermark = watermark
	const fields = "id,name,mimeType,size,modifiedTime,parents,trashed,starred"
	params := url.Values{"pageSize": {"24"}, "includeItemsFromAllDrives": {"true"}}
	files := map[string]driveFile{}
	if delta {
		params.Set("pageToken", watermark)
		params.Set("includeRemoved", "true")
		params.Set("fields", "nextPageToken,newStartPageToken,changes(fileId,removed,file("+fields+"))")
		var changes struct {
			NextPageToken, NewStartPageToken string
			Changes                          []struct {
				FileID  string
				Removed bool
				File    driveFile
			}
		}
		if err := read("/changes", params, &changes); err != nil {
			return page, err
		}
		page.Next = changes.NextPageToken
		page.Watermark = changes.NewStartPageToken
		if page.Next != "" {
			if page.Next == watermark {
				return page, ErrCategoryCursor
			}
			page.Watermark = page.Next
		}
		if page.Watermark == "" {
			return page, ErrCategoryCursor
		}
		for _, ch := range changes.Changes {
			if ch.FileID == "" {
				continue
			} // shared drive event
			if ch.FileID == root.ID && (ch.Removed || ch.File.Trashed) {
				return page, ErrDenied
			}
			if ch.Removed {
				files[ch.FileID] = driveFile{ID: ch.FileID, Trashed: true}
				continue
			}
			if ch.File.ID != ch.FileID || ch.File.MimeType == "" {
				return page, ErrInvalidPath
			}
			files[ch.FileID] = ch.File
		}
	} else {
		// Shared drive hierarchies cannot terminate at the My Drive root.
		// Keep individually shared My Drive items and all delta removals.
		const myDriveCursor = "my-drive-v1:"
		if c.rootFolder == "root" {
			// Never splice an all-drives continuation into the narrower
			// query. The worker restarts full scans without losing rows.
			if token != "" {
				raw, ok := strings.CutPrefix(token, myDriveCursor)
				if !ok || raw == "" {
					return GoogleCategoryPage{}, ErrCategoryCursor
				}
				token = raw
			}
			params.Set("includeItemsFromAllDrives", "false")
		}
		params.Set("fields", "nextPageToken,incompleteSearch,files("+fields+")")
		params.Set("q", "trashed = false and mimeType != "+driveQuote(folderMime))
		if token != "" {
			params.Set("pageToken", token)
		}
		var result struct {
			Files            []driveFile
			NextPageToken    string
			IncompleteSearch bool
		}
		if err := read("/files", params, &result); err != nil {
			return page, err
		}
		if result.NextPageToken != "" && result.NextPageToken == token {
			return page, ErrCategoryCursor
		}
		page.Next = result.NextPageToken
		if c.rootFolder == "root" && page.Next != "" {
			page.Next = myDriveCursor + page.Next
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
	parent := func(id string) (driveFile, error) {
		mu.Lock()
		if v := cache[id]; v != nil {
			mu.Unlock()
			<-v.ready
			return v.file.driveFile, v.err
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
				return driveFile{}, v.err
			}
			if clean && time.Now().Before(prior.until) {
				v.file = cached
				return cached.driveFile, nil
			}
		}
		v.file, v.err = folder(id)
		if allowed := v.file.Capabilities.CanListChildren; v.err == nil && allowed != nil && !*allowed {
			v.err = ErrDenied
		}
		return v.file.driveFile, v.err
	}
	var wg sync.WaitGroup
	slots := make(chan struct{}, 6)
	for _, f := range files {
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
			var ancestors []string
			var prefix string
			var linked bool
			var err error
			if !f.Trashed && f.MimeType != shortcutMime {
				prefix, linked, err = metadataPrefix(f, root.ID, func(id string) (driveFile, error) {
					ancestors = append(ancestors, id)
					return parent(id)
				})
				// An unrepresentable name or unreachable parent excludes this
				// item. A transient failure invalidates the entire page.
				if err != nil && !errors.Is(err, ErrMissing) && !errors.Is(err, ErrInvalidPath) {
					cancel(err)
					return
				}
			}
			mu.Lock()
			defer mu.Unlock()
			switch {
			case !linked:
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
				page.Items = append(page.Items, f.metadataItem(prefix, true))
			}
		})
	}
	wg.Wait()
	if err := context.Cause(ctx); err != nil {
		return GoogleCategoryPage{}, err
	}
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
