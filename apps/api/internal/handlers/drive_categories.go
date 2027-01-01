package handlers

import (
	"context"
	"path"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/jackc/pgx/v5/stdlib"
)

type categoryEntry struct {
	DriveEntry
	Prefix   string `json:"prefix"`
	Category string `json:"category"`
	// Signed per user when the page is sent, never stored.
	ThumbnailURL string         `json:"thumbnail_url,omitempty"`
	Pools        []categoryPool `json:"pools,omitempty"`
}

type categoryPage struct {
	excluded bool
	files    []DriveEntry
	dirs     []string
	token    string
	partial  bool
	err      error
}

// The limit covers outstanding calls even after a non-cancellable provider
// SDK outlives its HTTP request. Google also bounds parent reads internally.
var categorySlots = make(chan struct{}, 8)

func (h *s3GatewayHandler) categoryRead(ctx context.Context, owner categoryOwner, a accountWithProvider, dir categoryDir) categoryPage {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if !h.categories.reserve(owner) {
		return categoryPage{err: context.DeadlineExceeded}
	}
	select {
	case categorySlots <- struct{}{}:
	case <-ctx.Done():
		h.categories.release(owner)
		return categoryPage{err: ctx.Err()}
	}
	done := make(chan categoryPage, 1)
	go func() {
		defer h.categories.release(owner)
		defer func() { <-categorySlots }()
		conn, err := h.app.Connectors.CategoryConnector(ctx, connectors.AccountInput{ID: a.ID, Settings: a.Settings}, a.Provider.Protocol, a.Provider.Slug)
		if err != nil {
			done <- categoryPage{err: err}
			return
		}
		done <- listCategoryPage(ctx, a, conn, dir)
	}()
	select {
	case <-ctx.Done():
		return categoryPage{err: ctx.Err()}
	case p := <-done:
		return p
	}
}

var md5ETag = regexp.MustCompile(`^[0-9a-f]{32}$`)

// objectMD5 returns the ETag of a single-part S3 upload. Encrypted objects have
// another digest of that shape, which matches no file.
func objectMD5(protocol, etag string) string {
	if etag = strings.ToLower(etag); protocol == "s3_compatible" && md5ETag.MatchString(etag) {
		return etag
	}
	return ""
}

func listCategoryPage(ctx context.Context, a accountWithProvider, conn connectors.Connector, dir categoryDir) categoryPage {
	if a.Provider.Slug == "google_drive" {
		lister, ok := conn.(connectors.MetadataLister)
		if !ok {
			return categoryPage{err: connectors.ErrNotSupported}
		}
		// Recent lists all non-trashed files in modified order, validating
		// ancestry without resolving names or dereferencing shortcuts.
		page, err := lister.Metadata(ctx, "recent", "", dir.token)
		return categoryPage{files: metadataEntries(page, a.StorageAccount), token: page.Next, partial: page.Partial, err: err}
	}
	page, err := connectors.CategoryObjects(ctx, conn, dir.prefix, dir.token, 100)
	if err != nil {
		return categoryPage{err: err}
	}
	p := categoryPage{dirs: page.CommonPrefixes}
	if page.IsTruncated {
		p.token = page.NextContinuationToken
		if p.token == "" || p.token == dir.token {
			return categoryPage{err: connectors.ErrInvalidPath}
		}
	}
	for _, obj := range page.Objects {
		prefix, name := path.Split(obj.Key)
		if name == "" {
			continue
		}
		if !strings.HasPrefix(obj.Key, dir.prefix) {
			p.partial = true
			continue
		}
		if !validDrivePath(obj.Key) {
			p.excluded = true
			continue
		}
		p.files = append(p.files, DriveEntry{
			MD5: objectMD5(a.Provider.Protocol, obj.ETag),
			ID:  obj.ID, Name: name, Prefix: prefix, Type: "file", Size: obj.Size,
			ContentType: obj.ContentType, LastModified: obj.LastModified,
			AccountID: a.ID.String(), AccountName: accountLabel(a.StorageAccount), ProviderSlug: a.Provider.Slug,
		})
	}
	return p
}

// Visit children before continuing the parent page. Thus pending work
// scales with tree depth instead of total directories. Never accept a
// provider-supplied absolute path, sibling, or traversal component.
func (p *categoryPosition) advance(dir categoryDir, page categoryPage) bool {
	p.pending = p.pending[:len(p.pending)-1]
	if page.token != "" {
		p.pending = append(p.pending, categoryDir{dir.prefix, page.token})
	}
	partial := page.partial
	for i := len(page.dirs) - 1; i >= 0; i-- {
		child := page.dirs[i]
		parent, name := path.Split(strings.TrimSuffix(child, "/"))
		if parent != dir.prefix || !strings.HasSuffix(child, "/") || !validDrivePath(name) {
			partial = true
			continue
		}
		p.pending = append(p.pending, categoryDir{prefix: child})
	}
	// Bound retained state per reference, even for hostile metadata.
	size := 0
	for _, d := range p.pending {
		size += 32 + len(d.prefix) + len(d.token)
	}
	if size > 128<<10 {
		p.pending = nil
		partial = true
	}
	if len(p.pending) == 0 {
		p.account++
	}
	return partial
}

func (h *s3GatewayHandler) DriveCategories(c fiber.Ctx) error {
	ws, err := h.driveWorkspace(c)
	if err != nil {
		return err
	}
	kind := c.Query("category")
	q := strings.ToLower(strings.TrimSpace(c.Query("q")))
	pool, err := parseCategoryPool(c.Query("pool_id"))
	if err != nil {
		return err
	}
	if (!validCategory(kind) && (kind != "" || c.Query("source") == "" && !pool.Valid)) || !validCategorySource(c.Query("source"), c.Query("drive_id")) || !utf8.ValidString(c.Query("q")) || utf8.RuneCountInString(q) > 200 || c.Query("account") != "" {
		return apperr.New(apperr.KindBadRequest, "Invalid category or filter")
	}
	if h.app.DB != nil {
		if _, pg := h.app.DB.Driver().(*stdlib.Driver); pg {
			user, _ := currentUser(c)
			return h.indexedCategories(c, categoryOwner{user, ws}, kind, q, pool)
		}
	}
	if c.Query("source") != "" || pool.Valid {
		return apperr.New(apperr.KindBadRequest, "Source or pool requires category index")
	}
	accounts, err := h.driveAccounts(c.Context(), ws, c)
	if err != nil {
		return err
	}
	user, _ := currentUser(c)
	owner := categoryOwner{user, ws}
	scope := categoryScope(c, ws, accounts, h.app.AccountsVersion())
	var pos categoryPosition
	if key := c.Query("cursor"); key != "" {
		var ok bool
		pos, ok = h.categories.load(key, scope)
		if !ok {
			return apperr.New(apperr.KindBadRequest, "Invalid or expired cursor")
		}
	}
	ctx, cancel := context.WithTimeout(c.Context(), 15*time.Second)
	defer cancel()
	data := []categoryEntry{}
	failed := []driveFailure{}
	retryable := false
	lastFailure := -1
	partial := false
	// A page bounds provider work even when no files match the filters.
	for reads := 0; reads < 8 && pos.account < len(accounts) && len(data) < 100; reads++ {
		if ctx.Err() != nil {
			retryable = true
			break
		}
		a := accounts[pos.account]
		if len(pos.pending) == 0 {
			pos.pending = []categoryDir{{}}
		}
		dir := pos.pending[len(pos.pending)-1]
		page := h.categoryRead(ctx, owner, a, dir)
		if page.err != nil {
			reason := failReason(page.err)
			// Keep the exact stack and page token on timeout, including
			// a deadline while waiting for provider capacity.
			if reason == "timeout" || ctx.Err() != nil || (reason != "denied" && (dir.token != "" || dir.prefix != "")) {
				retryable = true
				break
			}
			if lastFailure != pos.account {
				failed = append(failed, driveFailure{a.ID.String(), accountLabel(a.StorageAccount), a.Provider.Slug, reason})
				lastFailure = pos.account
			}
			partial = true
			// A denied subdirectory must not suppress accessible siblings.
			if dir.prefix != "" && reason == "denied" {
				pos.advance(dir, categoryPage{})
				continue
			}
			pos.pending = nil
			pos.account++
			continue
		}
		if pos.advance(dir, page) || page.excluded {
			partial = true
		}
		for _, f := range page.files {
			if f.Type != "file" || f.Shortcut || f.Unlinked || connectors.IsVirtualBlob(f.Prefix+f.Name) || !strings.Contains(strings.ToLower(f.Name), q) {
				continue
			}
			category := fileCategory(f.Name, f.ContentType)
			if kind == category || slices.Contains(categoryGroups[kind], category) {
				data = append(data, categoryEntry{DriveEntry: f, Prefix: f.Prefix, Category: category})
			}
		}
	}
	next := ""
	if pos.account < len(accounts) {
		next = h.categories.save(owner, scope, pos)
	}
	signThumbnails(h.app.Config.App.Secret, owner, data, time.Now())
	c.Set("Cache-Control", "private, no-store")
	return dtos.List(c, data, dtos.Metadata{"next_cursor": next, "partial": partial, "retryable": retryable, "failed_accounts": failed})
}
