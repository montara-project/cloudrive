package handlers

import (
	"context"
	"errors"
	"sort"
	"strings"
	"sync"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"

	"github.com/gofiber/fiber/v3"
)

// RecentFile uses a bucket-relative or Google account-relative key.
type RecentFile struct {
	Type             string    `json:"type,omitempty"`
	ReadOnly         bool      `json:"read_only,omitempty"`
	Shortcut         bool      `json:"shortcut,omitempty"`
	Starred          bool      `json:"starred,omitempty"`
	ID               string    `json:"id,omitempty"`
	AccountName      string    `json:"account_name,omitempty"`
	Unlinked         bool      `json:"unlinked,omitempty"`
	Key              string    `json:"key"`
	Bucket           string    `json:"bucket"`
	Size             int64     `json:"size"`
	ContentType      string    `json:"content_type,omitempty"`
	LastModified     time.Time `json:"last_modified"`
	StorageAccountID string    `json:"storage_account_id"`
	ProviderSlug     string    `json:"provider_slug,omitempty"`
	// The key opens through StorageAccountID. The uploader can be another account.
	UploaderAccountID string         `json:"uploader_account_id,omitempty"`
	UploaderName      string         `json:"uploader_name,omitempty"`
	Pools             []categoryPool `json:"pools,omitempty"`
	ancestors         []string
}

// RecentFiles merges bucket listings in modification order before applying
// the requested offset. Provider listing order need not be chronological.
func (h *s3GatewayHandler) RecentFiles(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	wsID, err := pathID(c, "wsId", "Invalid workspace id")
	if err != nil {
		return err
	}

	workspace, err := h.app.Repositories.Workspace.Get(c.Context(), wsID)
	if err != nil {
		return err
	}

	member, err := requireOrgMember(c.Context(), h.app, workspace.OrganizationID, userID)
	if err != nil {
		return err
	}

	var q dtos.ListQuery
	if err := lib.ValidateRequestQuery(c, &q); err != nil {
		return err
	}
	q.Clamp()
	ctx := c.Context()

	var mu sync.Mutex
	var result recentListing
	failed := 0
	const batch = 100
	for offset := 0; ; offset += batch {
		buckets, err := h.repo().ListByWorkspace(ctx, wsID, repositories.ListParams{
			Sorted: "id:asc", Offset: offset, Limit: batch,
		})
		if err != nil {
			return err
		}
		var wg sync.WaitGroup
		for _, bucket := range buckets {
			wg.Go(func() {
				bucketCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
				defer cancel()
				listing, err := h.recentFilesForBucket(bucketCtx, bucket, q)
				mu.Lock()
				defer mu.Unlock()
				if err != nil {
					failed++
					return
				}
				result.partial += listing.partial
				result.total += listing.total
				result.files = append(result.files, listing.files...)
				result.keepNewest(q)
			})
		}
		wg.Wait()
		if len(buckets) < batch {
			break
		}
	}

	failedAccounts, partialAccounts, err := h.mergeGoogleRecent(ctx, wsID, q, &result)
	if err != nil {
		return err
	}
	files, meta := result.page(q)
	if err := tagRecentUploaders(ctx, h.app.DB, wsID, files); err != nil {
		return err
	}
	// Pool names are for owners and admins, as on the category pages.
	if memberHasRole(member, []string{"owner", "admin"}) {
		if err := tagRecentPools(ctx, h.app.DB, wsID, files); err != nil {
			return err
		}
	}
	meta["failed_accounts"] = failedAccounts
	meta["partial_accounts"] = partialAccounts
	meta["failed_buckets"] = failed
	return dtos.List(c, files, meta)
}

type recentListing struct {
	partial int
	files   []RecentFile
	total   int
}

// Bound the retained candidates after each connector page and bucket merge.
func (r *recentListing) keepNewest(q dtos.ListQuery) {
	sort.Slice(r.files, func(i, j int) bool {
		a, b := r.files[i], r.files[j]
		if !a.LastModified.Equal(b.LastModified) {
			return a.LastModified.After(b.LastModified)
		}
		if a.Bucket != b.Bucket {
			return a.Bucket < b.Bucket
		}
		if a.StorageAccountID != b.StorageAccountID {
			return a.StorageAccountID < b.StorageAccountID
		}
		if a.Key != b.Key {
			return a.Key < b.Key
		}
		return a.ID < b.ID
	})
	if len(r.files)-q.Offset > q.Limit {
		r.files = r.files[:q.Offset+q.Limit]
	}
}

func (r recentListing) page(q dtos.ListQuery) ([]RecentFile, dtos.Metadata) {
	meta := dtos.ListMeta(r.total, q.Offset, q.Limit)
	meta["partial_buckets"] = r.partial
	if q.Offset >= len(r.files) {
		return []RecentFile{}, meta
	}
	return r.files[q.Offset:], meta
}

func (h *s3GatewayHandler) recentFilesForBucket(
	ctx context.Context, bucket models.S3Bucket, q dtos.ListQuery,
) (recentListing, error) {
	if bucket.Pooled() { // pools have their own file pages
		return recentListing{}, nil
	}
	account, provider, err := h.app.Repositories.StorageAccount.GetWithProvider(ctx, bucket.StorageAccountID.UUID)
	if err != nil {
		return recentListing{}, err
	}
	if provider.Slug == "google_drive" {
		return recentListing{}, nil
	} // listed once per account
	if account.Status != "active" {
		return recentListing{}, errors.New("storage account is not active")
	}

	conn, err := ConnectorRegistry(h.app).For(
		ctx,
		connectors.AccountInput{ID: account.ID, Settings: account.Settings},
		provider.Protocol, provider.Slug,
	)
	if err != nil {
		return recentListing{}, err
	}

	return listRecent(ctx, conn, bucket, provider.Slug, q)
}

const recentPageLimit = 5

func listRecent(ctx context.Context, conn connectors.Connector, bucket models.S3Bucket, slug string, q dtos.ListQuery) (recentListing, error) {
	conn = connectors.WithoutVirtualBlobs(conn)
	scope := strings.TrimPrefix(bucket.RootPrefix, "/")
	if scope != "" && !strings.HasSuffix(scope, "/") {
		scope += "/"
	}
	var result recentListing
	pages := 0
	err := walkObjectPages(ctx, conn, scope, "", 1000, recentPageLimit, func(page connectors.ListPage) bool {
		pages++
		if pages == recentPageLimit && page.IsTruncated {
			result.partial = 1
		}
		for _, object := range page.Objects {
			key, ok := strings.CutPrefix(object.Key, scope)
			if !ok || key == "" || strings.HasSuffix(key, "/") {
				continue
			}
			result.total++
			result.files = append(result.files, RecentFile{
				Key: key, Bucket: bucket.Name, Size: object.Size,
				ContentType: object.ContentType, LastModified: object.LastModified,
				StorageAccountID: bucket.StorageAccountID.UUID.String(), ProviderSlug: slug,
			})
		}
		result.keepNewest(q)
		return true
	})
	if err != nil && pages > 0 && errors.Is(ctx.Err(), context.DeadlineExceeded) {
		result.partial = 1
		return result, nil
	}
	return result, err
}
