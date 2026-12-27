package handlers

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"sort"
	"strings"
	"sync"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type s3GatewayHandler struct {
	app *app.Application
}

func (h *s3GatewayHandler) repo() *repositories.S3BucketRepository {
	return &h.app.Repositories.S3Bucket
}

// authorizeWorkspace loads the workspace and requires the user to be an
// organization owner/admin for creation/issuance flows.
func (h *s3GatewayHandler) authorizeWorkspace(c fiber.Ctx, wsID, userID uuid.UUID) (models.Workspace, error) {
	workspace, err := h.app.Repositories.Workspace.Get(c.Context(), wsID)
	if err != nil {
		return models.Workspace{}, err
	}

	if _, err := requireOrgMember(c.Context(), h.app, workspace.OrganizationID, userID, "owner", "admin"); err != nil {
		return models.Workspace{}, err
	}

	return workspace, nil
}

// --- S3 credentials (SigV4 access keys) ---

// CreateCredential issues a SigV4 access key for the workspace. The secret is
// generated server-side, shown exactly once in this response, and stored
// encrypted (AES-256-GCM) — it can never be retrieved again.
func (h *s3GatewayHandler) CreateCredential(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	wsID, err := pathID(c, "wsId", "Invalid workspace id")
	if err != nil {
		return err
	}

	workspace, err := h.authorizeWorkspace(c, wsID, userID)
	if err != nil {
		return err
	}

	// Body is optional (label only); ValidateRequestBody treats an absent
	// body as an empty object.
	req := &dtos.CreateS3CredentialRequest{}
	if err := lib.ValidateRequestBody(c, req); err != nil {
		return err
	}

	accessKeyID := "CR" + strings.ToUpper(randomToken(12))
	secretKey := randomToken(32)

	credential := models.S3Credential{
		OrganizationID: workspace.OrganizationID,
		WorkspaceID:    workspace.ID,
		UserID:         userID,
		AccessKeyID:    accessKeyID,
		Status:         "active",
	}
	if req.Label != "" {
		credential.Label = &req.Label
	}
	if credential.ID, err = uuid.NewV7(); err != nil {
		return err
	}

	credential, err = h.app.Repositories.S3Credential.Create(c.Context(), credential, []byte(secretKey))
	if err != nil {
		return err
	}

	return dtos.Created(c, dtos.S3CredentialResponse{
		ID:          credential.ID,
		WorkspaceID: credential.WorkspaceID,
		AccessKeyID: credential.AccessKeyID,
		SecretKey:   secretKey,
		Label:       credential.Label,
		Status:      credential.Status,
		CreatedAt:   credential.CreatedAt,
	}, "Credential created")
}

// ListCredentials returns the workspace's access keys (never their secrets).
func (h *s3GatewayHandler) ListCredentials(c fiber.Ctx) error {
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

	if _, err := requireOrgMember(c.Context(), h.app, workspace.OrganizationID, userID); err != nil {
		return err
	}

	var q dtos.ListQuery
	if err := lib.ValidateRequestQuery(c, &q); err != nil {
		return err
	}
	q.Clamp()

	params := listParams(q)

	credentials, err := h.app.Repositories.S3Credential.ListByWorkspace(c.Context(), wsID, params)
	if err != nil {
		return err
	}
	total, err := h.app.Repositories.S3Credential.CountByWorkspace(c.Context(), wsID)
	if err != nil {
		return err
	}

	return dtos.List(c, credentials, dtos.ListMeta(int(total), q.Offset, q.Limit))
}

// RevokeCredential disables an access key; it stops authenticating
// immediately. Requires owner or admin.
func (h *s3GatewayHandler) RevokeCredential(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	wsID, err := pathID(c, "wsId", "Invalid workspace id")
	if err != nil {
		return err
	}
	credentialID, err := pathID(c, "credentialId", "Invalid credential id")
	if err != nil {
		return err
	}

	if _, err := h.authorizeWorkspace(c, wsID, userID); err != nil {
		return err
	}

	credential, err := h.app.Repositories.S3Credential.Get(c.Context(), credentialID)
	if err != nil {
		return err
	}
	if credential.WorkspaceID != wsID {
		return apperr.New(apperr.KindForbidden, "Credential belongs to a different workspace")
	}

	if err := h.app.Repositories.S3Credential.UpdateStatus(c.Context(), credentialID, "revoked"); err != nil {
		return err
	}

	return dtos.Message(c, fiber.StatusOK, "Credential revoked")
}

// --- S3 buckets (mapping to storage accounts) ---

// CreateBucket maps a new S3 bucket name onto a connected storage account.
func (h *s3GatewayHandler) CreateBucket(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	wsID, err := pathID(c, "wsId", "Invalid workspace id")
	if err != nil {
		return err
	}

	workspace, err := h.authorizeWorkspace(c, wsID, userID)
	if err != nil {
		return err
	}

	req := &dtos.CreateS3BucketRequest{}
	if err := lib.ValidateRequestBody(c, req); err != nil {
		return err
	}

	accountID, err := uuid.Parse(req.StorageAccountID)
	if err != nil {
		return apperr.New(apperr.KindBadRequest, "Invalid storage_account_id")
	}

	account, err := h.app.Repositories.StorageAccount.Get(c.Context(), accountID)
	if err != nil {
		return err
	}
	if account.WorkspaceID != wsID {
		return apperr.New(apperr.KindForbidden, "Storage account belongs to a different workspace")
	}

	bucket := models.S3Bucket{
		OrganizationID:   workspace.OrganizationID,
		WorkspaceID:      workspace.ID,
		Name:             req.Name,
		StorageAccountID: accountID,
		RootPrefix:       req.RootPrefix,
		CreatedBy:        userID,
	}
	if bucket.ID, err = uuid.NewV7(); err != nil {
		return err
	}

	if err := h.repo().Create(c.Context(), bucket); err != nil {
		return err
	}

	// Re-read so the response carries the DB-set timestamps.
	bucket, err = h.repo().Get(c.Context(), bucket.ID)
	if err != nil {
		return err
	}
	return dtos.Created(c, bucket, "Bucket mapping created")
}

// ListBuckets returns the workspace's bucket mappings.
func (h *s3GatewayHandler) ListBuckets(c fiber.Ctx) error {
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

	if _, err := requireOrgMember(c.Context(), h.app, workspace.OrganizationID, userID); err != nil {
		return err
	}

	var q dtos.ListQuery
	if err := lib.ValidateRequestQuery(c, &q); err != nil {
		return err
	}
	q.Clamp()

	params := listParams(q)

	buckets, err := h.repo().ListByWorkspace(c.Context(), wsID, params)
	if err != nil {
		return err
	}
	total, err := h.repo().CountByWorkspace(c.Context(), wsID)
	if err != nil {
		return err
	}

	return dtos.List(c, buckets, dtos.ListMeta(int(total), q.Offset, q.Limit))
}

// DeleteBucket removes the bucket mapping only — objects in the backing
// storage account are untouched. Requires owner or admin.
func (h *s3GatewayHandler) DeleteBucket(c fiber.Ctx) error {
	userID, err := currentUser(c)
	if err != nil {
		return err
	}

	wsID, err := pathID(c, "wsId", "Invalid workspace id")
	if err != nil {
		return err
	}
	bucketID, err := pathID(c, "bucketId", "Invalid bucket id")
	if err != nil {
		return err
	}

	if _, err := h.authorizeWorkspace(c, wsID, userID); err != nil {
		return err
	}

	bucket, err := h.repo().Get(c.Context(), bucketID)
	if err != nil {
		return err
	}
	if bucket.WorkspaceID != wsID {
		return apperr.New(apperr.KindForbidden, "Bucket belongs to a different workspace")
	}

	if err := h.repo().Delete(c.Context(), bucketID); err != nil {
		return err
	}

	return dtos.Message(c, fiber.StatusOK, "Bucket mapping deleted")
}

// randomToken returns n random bytes as unpadded base64 (URL-safe).
func randomToken(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err) // crypto/rand failure is unrecoverable
	}
	return strings.TrimRight(base64.RawURLEncoding.EncodeToString(b), "=")
}

// --- Recent files ---

// RecentFile is one object aggregated across the workspace's gateway buckets.
// Key is relative to the bucket's root prefix, so it reads like the path the
// uploader used.
type RecentFile struct {
	Key              string    `json:"key"`
	Bucket           string    `json:"bucket"`
	Size             int64     `json:"size"`
	ContentType      string    `json:"content_type,omitempty"`
	LastModified     time.Time `json:"last_modified"`
	StorageAccountID string    `json:"storage_account_id"`
	ProviderSlug     string    `json:"provider_slug,omitempty"`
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

	if _, err := requireOrgMember(c.Context(), h.app, workspace.OrganizationID, userID); err != nil {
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

	files, meta := result.page(q)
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
		return a.Key < b.Key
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
	account, provider, err := h.app.Repositories.StorageAccount.GetWithProvider(ctx, bucket.StorageAccountID)
	if err != nil {
		return recentListing{}, err
	}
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
	scope := strings.TrimPrefix(bucket.RootPrefix, "/")
	if scope != "" && !strings.HasSuffix(scope, "/") {
		scope += "/"
	}
	// Drive returns folders as objects unless a directory delimiter is set.
	delimiter := ""
	if slug == "google_drive" {
		delimiter = "/"
	}

	var result recentListing
	pages := 0
	err := walkObjectPages(ctx, conn, scope, delimiter, 1000, recentPageLimit, func(page connectors.ListPage) {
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
				StorageAccountID: bucket.StorageAccountID.String(), ProviderSlug: slug,
			})
		}
		result.keepNewest(q)
	})
	if err != nil && pages > 0 && errors.Is(ctx.Err(), context.DeadlineExceeded) {
		result.partial = 1
		return result, nil
	}
	return result, err
}

func walkObjectPages(ctx context.Context, conn connectors.Connector, prefix, delimiter string, limit, maxPages int, visit func(connectors.ListPage)) error {
	token := ""
	seen := map[string]bool{"": true}
	for pageNo := 1; ; pageNo++ {
		if err := ctx.Err(); err != nil {
			return err
		}
		page, err := conn.ListObjects(ctx, prefix, delimiter, token, limit)
		if err != nil {
			return err
		}
		visit(page)
		if pageNo == maxPages || !page.IsTruncated {
			return nil
		}
		token = page.NextContinuationToken
		if seen[token] {
			return errors.New("invalid continuation token from provider")
		}
		seen[token] = true
	}
}

// --- My Drive ---

// DriveEntry is one folder or file at a prefix inside a provider account's
// drive, the shape the My Drive browser renders per row.
type DriveEntry struct {
	Name         string    `json:"name"`
	Type         string    `json:"type"` // "folder" | "file"
	Size         int64     `json:"size"`
	ContentType  string    `json:"content_type,omitempty"`
	LastModified time.Time `json:"last_modified"`
	AccountID    string    `json:"account_id"`
	AccountName  string    `json:"account_name"`
	ProviderSlug string    `json:"provider_slug,omitempty"`
}

// driveListCap bounds entries fetched per account before the merge.
const driveListCap = 200

// Drive browses provider accounts' drives like a file manager: with no
// `account` param it merges one level of every active account in the
// workspace (folders via the "/" delimiter, then files); with `account` it
// browses that single account. `prefix` navigates into folders.
func (h *s3GatewayHandler) Drive(c fiber.Ctx) error {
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

	if _, err := requireOrgMember(c.Context(), h.app, workspace.OrganizationID, userID); err != nil {
		return err
	}

	var q dtos.ListQuery
	if err := lib.ValidateRequestQuery(c, &q); err != nil {
		return err
	}
	limit := q.Limit
	if limit <= 0 || limit > 500 {
		limit = 200
	}

	prefix := strings.TrimPrefix(c.Query("prefix"), "/")
	if prefix != "" && !strings.HasSuffix(prefix, "/") {
		prefix += "/"
	}

	accounts, err := h.app.Repositories.StorageAccount.ListByWorkspace(c.Context(), wsID, repositories.ListParams{Limit: 100})
	if err != nil {
		return err
	}

	// An explicit account param scopes the browse to one provider account.
	if accountParam := c.Query("account"); accountParam != "" {
		accountID, err := uuid.Parse(accountParam)
		if err != nil {
			return apperr.New(apperr.KindBadRequest, "Invalid account id")
		}
		filtered := accounts[:0]
		for _, account := range accounts {
			if account.ID == accountID {
				filtered = append(filtered, account)
			}
		}
		accounts = filtered
	}

	ctx, cancel := context.WithTimeout(c.Context(), 15*time.Second)
	defer cancel()

	var (
		mu        sync.Mutex
		wg        sync.WaitGroup
		entries   = make([]DriveEntry, 0, len(accounts))
		scopedErr error
	)
	scoped := c.Query("account") != ""
	for _, account := range accounts {
		if account.Status != "active" {
			continue
		}
		wg.Add(1)
		go func(account models.StorageAccount) {
			defer wg.Done()
			list, err := h.driveEntriesForAccount(ctx, account, prefix, driveListCap, scoped)
			if err != nil {
				if scoped {
					scopedErr = err
				}
				return
			}
			mu.Lock()
			entries = append(entries, list...)
			mu.Unlock()
		}(account)
	}
	wg.Wait()

	if scopedErr != nil {
		return scopedErr
	}

	// Folders first (alphabetical), then newest files — the file-manager order.
	sort.Slice(entries, func(i, j int) bool {
		fi, fj := entries[i].Type == "folder", entries[j].Type == "folder"
		if fi != fj {
			return fi
		}
		if fi && fj && strings.ToLower(entries[i].Name) != strings.ToLower(entries[j].Name) {
			return strings.ToLower(entries[i].Name) < strings.ToLower(entries[j].Name)
		}
		if entries[i].LastModified.Equal(entries[j].LastModified) {
			if entries[i].AccountID != entries[j].AccountID {
				return entries[i].AccountID < entries[j].AccountID
			}
			return entries[i].Name < entries[j].Name
		}
		return entries[i].LastModified.After(entries[j].LastModified)
	})
	total := len(entries)
	entries = entries[min(total, max(q.Offset, 0)):]
	if len(entries) > limit {
		entries = entries[:limit]
	}

	return dtos.List(c, entries, dtos.ListMeta(total, q.Offset, limit))
}

// driveEntriesForAccount lists one level of the account's drive at prefix.
func (h *s3GatewayHandler) driveEntriesForAccount(
	ctx context.Context, account models.StorageAccount, prefix string, limit int, scoped bool,
) ([]DriveEntry, error) {
	_, provider, err := h.app.Repositories.StorageAccount.GetWithProvider(ctx, account.ID)
	if err != nil {
		return nil, err
	}

	conn, err := ConnectorRegistry(h.app).For(
		ctx,
		connectors.AccountInput{ID: account.ID, Settings: account.Settings},
		provider.Protocol, provider.Slug,
	)
	if err != nil {
		return nil, err
	}

	var page connectors.ListPage
	if scoped {
		// A bookmarked file may have moved to a later provider page.
		err = walkObjectPages(ctx, conn, prefix, "/", limit, 0, func(next connectors.ListPage) {
			page.Objects = append(page.Objects, next.Objects...)
			page.CommonPrefixes = append(page.CommonPrefixes, next.CommonPrefixes...)
		})
	} else {
		page, err = conn.ListObjects(ctx, prefix, "/", "", limit)
	}
	if err != nil {
		return nil, err
	}

	// Connector keys/prefixes are relative to the account's root prefix.
	displayName := func(raw string) string {
		return strings.TrimSuffix(strings.TrimPrefix(raw, prefix), "/")
	}

	accountName := account.DisplayName
	if account.AccountEmail != nil && *account.AccountEmail != "" {
		accountName = *account.AccountEmail
	}

	entries := make([]DriveEntry, 0, len(page.CommonPrefixes)+len(page.Objects))
	for _, folder := range page.CommonPrefixes {
		name := displayName(folder)
		if name == "" {
			continue
		}
		entries = append(entries, DriveEntry{
			Name: name, Type: "folder", LastModified: time.Time{},
			AccountID: account.ID.String(), AccountName: accountName, ProviderSlug: provider.Slug,
		})
	}
	for _, object := range page.Objects {
		name := displayName(object.Key)
		if name == "" || strings.HasSuffix(object.Key, "/") {
			continue // directory marker
		}
		entries = append(entries, DriveEntry{
			Name: name, Type: "file", Size: object.Size, ContentType: object.ContentType,
			LastModified: object.LastModified,
			AccountID:    account.ID.String(), AccountName: accountName, ProviderSlug: provider.Slug,
		})
	}
	return entries, nil
}
