package handlers

import (
	"context"
	"errors"
	"sync"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"
	"github.com/google/uuid"
)

func (h *s3GatewayHandler) mergeGoogleRecent(ctx context.Context, ws uuid.UUID, q dtos.ListQuery, result *recentListing) (int, int, error) {
	var failed, partial int
	var mu sync.Mutex
	const batch = 100
	for offset := 0; ; offset += batch {
		accounts, err := h.app.Repositories.StorageAccount.ListByWorkspace(ctx, ws, repositories.ListParams{Sorted: "id:asc", Offset: offset, Limit: batch})
		if err != nil {
			return 0, 0, err
		}
		var wg sync.WaitGroup
		slots := make(chan struct{}, 4)
		for _, account := range accounts {
			slots <- struct{}{}
			wg.Go(func() {
				defer func() { <-slots }()
				ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
				defer cancel()
				listing, err := h.recentAccount(ctx, ws, account.ID, q)
				mu.Lock()
				defer mu.Unlock()
				if err != nil {
					failed++
					return
				}
				partial += listing.partial
				result.total += listing.total
				result.files = append(result.files, listing.files...)
				result.keepNewest(q)
			})
		}
		wg.Wait()
		if len(accounts) < batch {
			return failed, partial, nil
		}
	}
}

func (h *s3GatewayHandler) recentAccount(ctx context.Context, ws, id uuid.UUID, q dtos.ListQuery) (recentListing, error) {
	a, p, err := h.app.Repositories.StorageAccount.GetWithProvider(ctx, id)
	if err != nil || p.Slug != "google_drive" {
		return recentListing{}, err
	}
	if !googleAvailable(ws, a, p) {
		return recentListing{}, connectors.ErrDenied
	}
	conn, err := ConnectorRegistry(h.app).For(ctx, connectors.AccountInput{ID: id, Settings: a.Settings}, p.Protocol, p.Slug)
	if err != nil {
		return recentListing{}, err
	}
	source, ok := conn.(connectors.MetadataLister)
	if !ok {
		return recentListing{}, connectors.ErrNotSupported
	}
	return googleRecent(ctx, a, source, q)
}

func googleRecent(ctx context.Context, a models.StorageAccount, source connectors.MetadataLister, q dtos.ListQuery) (recentListing, error) {
	var result recentListing
	seen := map[string]bool{}
	token := ""
	for range recentPageLimit {
		if seen[token] {
			return result, errors.New("repeated Google page token")
		}
		seen[token] = true
		page, err := source.Metadata(ctx, "recent", "", token)
		if err != nil {
			if result.total == 0 {
				return result, err
			}
			result.partial = 1
			return result, nil
		}
		if page.Partial {
			result.partial = 1
		}
		for i, entry := range metadataEntries(page, a) {
			result.files = append(result.files, RecentFile{
				Type: entry.Type, ReadOnly: entry.ReadOnly, Shortcut: entry.Shortcut,
				Starred: entry.Starred, ID: entry.ID, Key: page.Items[i].Key,
				Size: entry.Size, LastModified: entry.LastModified, ContentType: entry.ContentType,
				StorageAccountID: entry.AccountID, AccountName: entry.AccountName,
				ProviderSlug: entry.ProviderSlug, Unlinked: entry.Unlinked,
			})
			result.total++
		}
		result.keepNewest(q)
		token = page.Next
		if token == "" {
			return result, nil
		}
		// Google sorts newest first. One extra result enables the next page.
		if result.total-q.Offset > q.Limit {
			return result, nil
		}
	}
	result.partial = 1
	return result, nil
}
