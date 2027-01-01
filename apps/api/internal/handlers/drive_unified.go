package handlers

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"path"
	"slices"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/repositories"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type accountWithProvider = repositories.DriveAccount

func (h *s3GatewayHandler) driveWorkspace(c fiber.Ctx) (uuid.UUID, error) {
	userID, err := currentUser(c)
	if err != nil {
		return uuid.Nil, err
	}

	wsID, err := pathID(c, "wsId", "Invalid workspace id")
	if err != nil {
		return uuid.Nil, err
	}

	workspace, err := h.app.Repositories.Workspace.Get(c.Context(), wsID)
	if err != nil {
		return uuid.Nil, err
	}

	if _, err := requireOrgMember(c.Context(), h.app, workspace.OrganizationID, userID); err != nil {
		return uuid.Nil, err
	}

	return wsID, nil
}

func (h *s3GatewayHandler) driveAccounts(ctx context.Context, ws uuid.UUID, c fiber.Ctx) ([]accountWithProvider, error) {
	repo := &h.app.Repositories.StorageAccount
	if raw := c.Query("account"); raw != "" {
		id, err := uuid.Parse(raw)
		if err != nil {
			return nil, apperr.New(apperr.KindBadRequest, "Invalid account id")
		}
		return repo.DriveAccounts(ctx, ws, &id)
	}
	accounts, err := repo.DriveAccounts(ctx, ws, nil)
	if err != nil {
		return nil, err
	}
	filter := func(raw string) map[string]bool {
		if raw == "" {
			return nil
		}
		values := map[string]bool{}
		for value := range strings.SplitSeq(raw, ",") {
			values[strings.TrimSpace(value)] = true
		}
		return values
	}
	ids, providers := filter(c.Query("accounts")), filter(c.Query("providers"))
	return slices.DeleteFunc(accounts, func(a accountWithProvider) bool {
		return ids != nil && !ids[a.ID.String()] || providers != nil && !providers[a.Provider.Slug]
	}), nil
}

func failReason(err error) string {
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		return "timeout"
	case errors.Is(err, connectors.ErrDenied), errors.Is(err, fs.ErrPermission):
		return "denied"
	case errors.Is(err, connectors.ErrGoogleQuota):
		return "quota"
	default:
		return "unavailable"
	}
}

type driveFailure struct {
	AccountID    string `json:"account_id"`
	AccountName  string `json:"account_name"`
	ProviderSlug string `json:"provider_slug"`
	Reason       string `json:"reason"`
}
type driveResult struct {
	entries []DriveEntry
	partial bool
	next    string
	err     error
}
type driveCollection struct {
	entries   []DriveEntry
	truncated []string
	failed    []driveFailure
	tokens    map[string]string
	err       error
}

func (h *s3GatewayHandler) driveConnector(ctx context.Context, a accountWithProvider) (connectors.Connector, error) {
	return ConnectorRegistry(h.app).For(ctx, connectors.AccountInput{ID: a.ID, Settings: a.Settings}, a.Provider.Protocol, a.Provider.Slug)
}

// Search entries are append-only. Publish the completed prefix so a blocked
// SDK cannot discard earlier pages when the account deadline expires.
type driveProgress struct{ latest atomic.Pointer[[]DriveEntry] }

func (p *driveProgress) publish(entries []DriveEntry) {
	if len(entries) > 0 {
		p.latest.Store(&entries)
	}
}
func (p *driveProgress) timeout(err error) driveResult {
	if errors.Is(err, context.DeadlineExceeded) {
		if entries := p.latest.Load(); entries != nil {
			return driveResult{entries: slices.Clone(*entries), partial: true}
		}
	}
	return driveResult{err: err}
}

type driveRead func(context.Context, accountWithProvider, connectors.Connector, *driveProgress) (driveResult, error)

// Some provider SDKs ignore context cancellation while listing. Keep the
// response deadline even in that case. A late result cannot mutate the merge.
func (h *s3GatewayHandler) readDriveAccount(ctx context.Context, a accountWithProvider, read driveRead) driveResult {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return driveResult{err: err}
	}
	var progress driveProgress
	done := make(chan driveResult, 1)
	go func() {
		conn, err := h.driveConnector(ctx, a)
		if err != nil {
			done <- driveResult{err: err}
			return
		}
		if err = ctx.Err(); err != nil {
			done <- driveResult{err: err}
			return
		}
		page, err := read(ctx, a, conn, &progress)
		page.err = err
		done <- page
	}()
	select {
	case <-ctx.Done():
		return progress.timeout(ctx.Err())
	case page := <-done:
		if ctx.Err() != nil {
			return progress.timeout(ctx.Err())
		}
		return page
	}
}

// Each worker owns one result slot. Merge after Wait in account order.
func (h *s3GatewayHandler) collectDrive(ctx context.Context, accounts []accountWithProvider, parallel int, read driveRead) driveCollection {
	slots := make(chan struct{}, parallel)
	results := make([]driveResult, len(accounts))
	var wg sync.WaitGroup
	for i, a := range accounts {
		slots <- struct{}{}
		wg.Go(func() {
			defer func() { <-slots }()
			results[i] = h.readDriveAccount(ctx, a, read)
		})
	}
	wg.Wait()
	out := driveCollection{entries: []DriveEntry{}, truncated: []string{}, failed: []driveFailure{}, tokens: map[string]string{}}
	for i, r := range results {
		a := accounts[i]
		id := a.ID.String()
		if r.err != nil {
			out.err = r.err
			out.failed = append(out.failed, driveFailure{id, accountLabel(a.StorageAccount), a.Provider.Slug, failReason(r.err)})
			continue
		}
		out.entries = append(out.entries, r.entries...)
		if r.partial {
			out.truncated = append(out.truncated, id)
		}
		if r.next != "" {
			out.tokens[id] = r.next
		}
	}
	return out
}

func encodeDriveCursor(tokens map[string]string) string {
	if len(tokens) == 0 {
		return ""
	}
	raw, _ := json.Marshal(tokens)
	return base64.RawURLEncoding.EncodeToString(raw)
}

func decodeDriveCursor(cursor string) (map[string]string, error) {
	if cursor == "" {
		return nil, nil
	}
	invalid := apperr.New(apperr.KindBadRequest, "Invalid cursor")
	raw, err := base64.RawURLEncoding.Strict().DecodeString(cursor)
	var tokens map[string]string
	if err != nil || json.Unmarshal(raw, &tokens) != nil || len(tokens) == 0 {
		return nil, invalid
	}
	for key, token := range tokens {
		if _, err := uuid.Parse(key); err != nil || token == "" {
			return nil, invalid
		}
	}
	return tokens, nil
}

func (h *s3GatewayHandler) DriveSearch(c fiber.Ctx) error {
	ws, err := h.driveWorkspace(c)
	if err != nil {
		return err
	}
	term := strings.Clone(strings.TrimSpace(c.Query("term")))
	if n := utf8.RuneCountInString(term); n < 2 || n > 200 || !utf8.ValidString(term) {
		return apperr.New(apperr.KindBadRequest, "Search term must contain 2 to 200 characters")
	}
	tokens, err := decodeDriveCursor(c.Query("cursor"))
	if err != nil {
		return err
	}
	accounts, err := h.driveAccounts(c.Context(), ws, c)
	if err != nil {
		return err
	}
	if tokens != nil {
		accounts = slices.DeleteFunc(accounts, func(a accountWithProvider) bool {
			return a.Provider.Slug != "google_drive" || tokens[a.ID.String()] == ""
		})
	}
	// Later pages only continue live Google cursors.
	var index map[string]*searchIndex
	if tokens == nil && len(accounts) > 0 {
		user, _ := currentUser(c)
		index, err = h.searchIndexed(c.Context(), categoryOwner{user, ws}, accounts, strings.ToLower(term))
		if err != nil {
			slog.Warn("search index unavailable, searching live", "error", err)
			index = nil
		}
	}
	live, tokens := liveSearch(accounts, index, tokens)
	result := h.collectDrive(c.Context(), live, 4, func(ctx context.Context, a accountWithProvider, conn connectors.Connector, progress *driveProgress) (driveResult, error) {
		if a.Provider.Slug == "google_drive" {
			lister, ok := conn.(connectors.MetadataLister)
			if !ok {
				return driveResult{}, connectors.ErrNotSupported
			}
			view, token := googleSearchView(tokens[a.ID.String()])
			page, err := lister.Metadata(ctx, view, term, token)
			if page.Next != "" && view == "search-folders" {
				page.Next = searchFoldersToken + page.Next
			}
			return driveResult{entries: metadataEntries(page, a.StorageAccount), partial: page.Partial, next: page.Next}, err
		}
		return searchObjects(ctx, a, conn, strings.ToLower(term), progress)
	})
	meta := mergeSearchIndex(&result, accounts, index)
	entries := result.entries
	h.markEmpty(c.Context(), ws, entries)
	sort.Slice(entries, func(i, j int) bool {
		a, b := entries[i], entries[j]
		if !a.LastModified.Equal(b.LastModified) {
			return a.LastModified.After(b.LastModified)
		}
		if a.AccountID != b.AccountID {
			return a.AccountID < b.AccountID
		}
		if a.Prefix+a.Name != b.Prefix+b.Name {
			return a.Prefix+a.Name < b.Prefix+b.Name
		}
		return a.ID < b.ID
	})
	// Search must include an explicit empty prefix at the account root.
	// Folder listings omit it so clients can use the current breadcrumb.
	type searchEntry struct {
		*DriveEntry
		Prefix string `json:"prefix"`
	}
	data := make([]searchEntry, len(entries))
	for i := range entries {
		data[i] = searchEntry{&entries[i], entries[i].Prefix}
	}
	meta["next_cursor"] = encodeDriveCursor(result.tokens)
	meta["partial"] = len(result.failed)+len(result.truncated) > 0
	meta["failed_accounts"] = result.failed
	return dtos.List(c, data, meta)
}

const searchDirectoryLimit = 500 // includes the account root

// Flat storage search returns files only. Local and SMB list one directory
// at a time, each with its own page budget. Bound the queue as well as visits.
func searchObjects(ctx context.Context, a accountWithProvider, conn connectors.Connector, term string, progress *driveProgress) (driveResult, error) {
	conn = connectors.WithoutVirtualBlobs(conn)
	var r driveResult
	dirs := []string{""}
	for i := 0; i < len(dirs); i++ {
		pages := 0
		err := walkObjectPages(ctx, conn, dirs[i], "", 1000, recentPageLimit, func(page connectors.ListPage) bool {
			pages++
			if pages == recentPageLimit && page.IsTruncated {
				r.partial = true
			}
			room := searchDirectoryLimit - len(dirs)
			if len(page.CommonPrefixes) > room {
				r.partial = true
			}
			dirs = append(dirs, page.CommonPrefixes[:min(room, len(page.CommonPrefixes))]...)
			for _, obj := range page.Objects {
				prefix, name := path.Split(obj.Key)
				if name == "" || !strings.Contains(strings.ToLower(name), term) {
					continue
				}
				r.entries = append(r.entries, DriveEntry{
					ID: obj.ID, Name: name, Prefix: prefix, Type: "file", Size: obj.Size,
					ContentType: obj.ContentType, LastModified: obj.LastModified,
					AccountID: a.ID.String(), AccountName: accountLabel(a.StorageAccount), ProviderSlug: a.Provider.Slug,
				})
				if len(r.entries) == driveListCap {
					r.partial = true
					progress.publish(r.entries)
					return false
				}
			}
			progress.publish(r.entries)
			return true
		})
		if errors.Is(err, context.DeadlineExceeded) && len(r.entries) > 0 {
			r.partial = true
			return r, nil
		}
		if err != nil {
			return driveResult{}, err
		}
		if len(r.entries) == driveListCap {
			break
		}
	}

	return r, nil
}
