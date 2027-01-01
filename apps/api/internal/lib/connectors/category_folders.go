package connectors

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"net/url"
)

const (
	itemFields     = "id,name,mimeType,size,modifiedTime,parents,trashed,starred,driveId,ownedByMe,sharedWithMeTime,owners(displayName)"
	categoryFields = itemFields + ",capabilities(canDownload)"
	folderFields   = itemFields + ",capabilities(canListChildren,canDownload)"
	// One page may relist this much below changed folders before a full
	// rescan becomes the better use of the request budget.
	subtreeLists = 10
	subtreeFiles = 400
)

// CategoryFolder digests the folder metadata that indexed paths depend on.
// Zero means unusable. Settled folders had everything below them relisted.
type CategoryFolder struct {
	Digest  uint64
	Settled bool
}

type categoryFoldersKey struct{}

// WithCategoryFolders supplies the digests the current index was built with.
func WithCategoryFolders(ctx context.Context, unchanged func(id string, digest uint64) bool) context.Context {
	return context.WithValue(ctx, categoryFoldersKey{}, unchanged)
}

func (f categoryFile) listable() bool {
	allowed := f.Capabilities.CanListChildren
	return f.MimeType == folderMime && !f.Trashed && (allowed == nil || *allowed)
}

// Only an owner is certain to see everything below a folder, so events on
// other people's folders always take the conservative path.
func (f categoryFile) folderDigest() uint64 {
	if !f.listable() || f.restored || f.DriveID != "" || f.OwnedByMe == nil || !*f.OwnedByMe {
		return 0
	}
	raw, _ := json.Marshal([]any{f.ID, f.Name, f.Parents, f.SharedWithMeTime != ""})
	sum := sha256.Sum256(raw)
	return binary.BigEndian.Uint64(sum[:]) | 1
}

// expandFolders replaces events on owned My Drive folders with the files
// below them. Folders it leaves in files still reset or rebuild the index.
func (page *GoogleCategoryPage) expandFolders(ctx context.Context, files map[string]categoryFile, rootID string, parent func(string) (driveFile, error), read func(string, url.Values, any) error) error {
	unchanged, _ := ctx.Value(categoryFoldersKey{}).(func(string, uint64) bool)
	page.Folders = map[string]CategoryFolder{}
	var changed []categoryFile
	for id, f := range files {
		digest := f.folderDigest()
		if digest == 0 || id == rootID {
			continue
		}
		if unchanged != nil && unchanged(id, digest) {
			delete(files, id)
			continue
		}
		changed = append(changed, f)
	}
	lists, found := 0, 0
	for _, f := range changed {
		_, linked, err := metadataPrefix(f.driveFile, rootID, parent)
		if err != nil && !errors.Is(err, ErrMissing) && !errors.Is(err, ErrInvalidPath) {
			return err
		}
		if err != nil || !linked {
			continue
		}
		delete(files, f.ID)
		pending := []categoryFile{f}
		for len(pending) > 0 && !page.Rescan {
			dir := pending[0]
			pending = pending[1:]
			if page.Folders[dir.ID].Settled {
				continue
			}
			if !dir.listable() || !googleReadID.MatchString(dir.ID) {
				page.Rescan = true
				break
			}
			page.Folders[dir.ID] = CategoryFolder{dir.folderDigest(), true}
			for token := ""; ; {
				if lists == subtreeLists || found > subtreeFiles {
					page.Rescan = true
					break
				}
				lists++
				var result struct {
					Files            []categoryFile
					NextPageToken    string
					IncompleteSearch bool
				}
				params := url.Values{"pageSize": {"100"}, "corpora": {"user"}, "includeItemsFromAllDrives": {"true"},
					"q":      {driveQuote(dir.ID) + " in parents and trashed = false"},
					"fields": {"nextPageToken,incompleteSearch,files(" + folderFields + ")"}}
				if token != "" {
					params.Set("pageToken", token)
				}
				err := read("/files", params, &result)
				// Only a plain denial concerns this folder alone. Account
				// authorization errors wrap ErrDenied and must propagate.
				if err != nil && err != ErrDenied && !errors.Is(err, ErrMissing) && !errors.Is(err, ErrCategoryCursor) {
					return err
				}
				if err != nil || result.IncompleteSearch || (token != "" && result.NextPageToken == token) {
					page.Rescan = true
					break
				}
				for _, child := range result.Files {
					if child.ID == "" || child.MimeType == "" || child.Name == "" {
						page.Rescan = true
						continue
					}
					event, seen := files[child.ID]
					switch {
					case child.MimeType == folderMime:
						// The change event is newer evidence than a listing.
						if !event.Trashed {
							pending = append(pending, child)
						}
					case !seen && child.MimeType != shortcutMime:
						files[child.ID] = child
						found++
					}
				}
				token = result.NextPageToken
				if token == "" || page.Rescan {
					break
				}
			}
		}
	}
	return nil
}

// recordFolders keeps the metadata each path on this page really used.
func (page *GoogleCategoryPage) recordFolders(cache map[string]*categoryLookup) {
	if page.Folders == nil {
		page.Folders = map[string]CategoryFolder{}
	}
	for id, v := range cache {
		f := page.Folders[id]
		f.Digest = 0
		if v.err == nil {
			f.Digest = v.file.folderDigest()
		}
		page.Folders[id] = f
	}
}
