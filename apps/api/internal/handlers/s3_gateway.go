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
	"golang.org/x/text/collate"
	"golang.org/x/text/language"
)

type s3GatewayHandler struct {
	categories categoryCursors
	app        *app.Application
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

	credential, secretKey, err := h.issueCredential(c.Context(), workspace, userID, req.Label, uuid.NullUUID{})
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

// issueCredential stores a new access key and returns its secret. A valid
// bucket limits the key to that bucket.
func (h *s3GatewayHandler) issueCredential(ctx context.Context, workspace models.Workspace, userID uuid.UUID, label string, bucket uuid.NullUUID) (models.S3Credential, string, error) {
	secretKey := randomToken(32)
	credential := models.S3Credential{
		OrganizationID: workspace.OrganizationID,
		WorkspaceID:    workspace.ID,
		UserID:         userID,
		BucketID:       bucket,
		AccessKeyID:    "CR" + strings.ToUpper(randomToken(12)),
		Status:         "active",
	}
	if label != "" {
		credential.Label = &label
	}
	var err error
	if credential.ID, err = uuid.NewV7(); err != nil {
		return models.S3Credential{}, "", err
	}
	credential, err = h.app.Repositories.S3Credential.Create(ctx, credential, []byte(secretKey))
	return credential, secretKey, err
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

	prefix := strings.TrimPrefix(req.RootPrefix, "/")
	if prefix != "" && !validDrivePath(strings.TrimSuffix(prefix, "/")) {
		return apperr.New(apperr.KindBadRequest, "Invalid bucket folder path")
	}
	bucket := models.S3Bucket{
		OrganizationID: workspace.OrganizationID,
		WorkspaceID:    workspace.ID,
		Name:           req.Name,
		RootPrefix:     req.RootPrefix,
		CreatedBy:      userID,
	}
	targets := 0
	for _, t := range []struct {
		raw string
		id  *uuid.NullUUID
	}{{req.StorageAccountID, &bucket.StorageAccountID}, {req.VirtualPoolID, &bucket.VirtualPoolID}, {req.SharedPoolID, &bucket.SharedPoolID}} {
		if t.raw == "" {
			continue
		}
		targets++
		if t.id.UUID, err = uuid.Parse(t.raw); err != nil {
			return apperr.New(apperr.KindBadRequest, "Invalid storage account or pool id")
		}
		t.id.Valid = true
	}
	if targets != 1 {
		return apperr.New(apperr.KindBadRequest, "Choose exactly one storage account, virtual pool or shared folder pool")
	}
	if bucket.Pooled() {
		ok, err := h.repo().PoolInWorkspace(c.Context(), bucket)
		if err != nil {
			return err
		}
		if !ok {
			return apperr.New(apperr.KindNotFound, "Pool not found in this workspace")
		}
	} else {
		if err := h.checkBucketAccount(c.Context(), wsID, bucket.StorageAccountID.UUID, strings.TrimSuffix(prefix, "/")); err != nil {
			return err
		}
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

	failedAccounts, partialAccounts, err := h.mergeGoogleRecent(ctx, wsID, q, &result)
	if err != nil {
		return err
	}
	files, meta := result.page(q)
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

func walkObjectPages(ctx context.Context, conn connectors.Connector, prefix, delimiter string, limit, maxPages int, visit func(connectors.ListPage) bool) error {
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
		if !visit(page) || pageNo == maxPages || !page.IsTruncated {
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

// driveListCap bounds entries fetched per account before the merge.
const driveListCap = 200

// Drive browses provider accounts' drives like a file manager: with no
// `account` param it merges one level of every active account in the
// workspace (folders via the "/" delimiter, then files); with `account` it
// browses that single account. `prefix` navigates into folders.
func (h *s3GatewayHandler) Drive(c fiber.Ctx) error {
	wsID, err := h.driveWorkspace(c)
	if err != nil {
		return err
	}
	if c.Query("account") == "" && c.Query("prefix") != "" {
		return apperr.New(apperr.KindBadRequest, "account is required inside a folder")
	}
	if c.Query("view") != "" {
		return h.driveMetadata(c, wsID)
	}

	var q dtos.ListQuery
	if err := lib.ValidateRequestQuery(c, &q); err != nil {
		return err
	}
	limit := q.Limit
	if limit <= 0 || limit > 500 {
		limit = 200
	}

	prefix := strings.TrimPrefix(strings.Clone(c.Query("prefix")), "/")
	if prefix != "" && !strings.HasSuffix(prefix, "/") {
		prefix += "/"
	}

	accounts, err := h.driveAccounts(c.Context(), wsID, c)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(c.Context(), 15*time.Second)
	defer cancel()
	scoped := c.Query("account") != ""
	if scoped && len(accounts) == 0 {
		return apperr.New(apperr.KindNotFound, "Storage account unavailable. Check the connection in Storage.")
	}
	result := h.collectDrive(ctx, accounts, 8, func(ctx context.Context, a accountWithProvider, conn connectors.Connector, _ *driveProgress) (driveResult, error) {
		return driveEntriesForAccount(ctx, a, conn, prefix, scoped)
	})
	if scoped && result.err != nil {
		return driveError(result.err)
	}
	entries := result.entries

	// Folders first (natural name order), then newest files. One collator
	// per request: a Collator keeps buffers and is not safe to share.
	collator := collate.New(language.Und, collate.Loose, collate.Numeric)
	sort.Slice(entries, func(i, j int) bool {
		return compareDriveEntries(collator, entries[i], entries[j]) < 0
	})
	total := len(entries)
	entries = entries[min(total, max(q.Offset, 0)):]
	if len(entries) > limit {
		entries = entries[:limit]
	}

	meta := dtos.ListMeta(total, q.Offset, limit)
	meta["failed_accounts"] = result.failed
	meta["truncated_accounts"] = result.truncated
	return dtos.List(c, entries, meta)
}

// Folders first by natural name, then files newest first; name, account
// and ID break ties so paging order is complete and stable.
func compareDriveEntries(collator *collate.Collator, a, b DriveEntry) int {
	fi, fj := a.Type == "folder", b.Type == "folder"
	if fi != fj {
		if fi {
			return -1
		}
		return 1
	}
	if !fi {
		if c := b.LastModified.Compare(a.LastModified); c != 0 {
			return c
		}
	}
	if c := collator.CompareString(a.Name, b.Name); c != 0 {
		return c
	}
	if c := strings.Compare(a.Name, b.Name); c != 0 {
		return c
	}
	if c := strings.Compare(a.AccountID, b.AccountID); c != 0 {
		return c
	}
	return strings.Compare(a.ID, b.ID)
}

func driveEntriesForAccount(ctx context.Context, a accountWithProvider, conn connectors.Connector, prefix string, scoped bool) (driveResult, error) {
	conn = connectors.WithoutVirtualBlobs(conn)
	var err error
	var page connectors.ListPage
	if scoped {
		// A bookmarked file may have moved to a later provider page.
		err = walkObjectPages(ctx, conn, prefix, "/", driveListCap, 0, func(next connectors.ListPage) bool {
			page.Objects = append(page.Objects, next.Objects...)
			page.CommonPrefixes = append(page.CommonPrefixes, next.CommonPrefixes...)
			page.FolderObjects = append(page.FolderObjects, next.FolderObjects...)
			return true
		})
	} else {
		// shortcut: merged roots fetch one page. Opening the account walks every page.
		page, err = conn.ListObjects(ctx, prefix, "/", "", driveListCap)
	}
	if err != nil {
		return driveResult{}, err
	}
	return driveResult{entries: drivePageEntries(page, a.StorageAccount, a.Provider, prefix), partial: page.IsTruncated}, nil
}
