package repositories

import (
	"context"

	"cloudrive/api/internal/models"

	"github.com/google/uuid"
)

// CollectionRepository owns collections and their items. Every statement
// carries the workspace, so an ID from another workspace reads as missing.
type CollectionRepository struct {
	BaseRepository
}

// Items of a disconnected account stay stored but are not shown or counted.
const collectionAccount = `
	JOIN storage_accounts a ON a.workspace_id = c.workspace_id AND a.status = 'active' AND a.deleted_at IS NULL
	JOIN providers p ON p.id = a.provider_id AND p.is_active AND p.deleted_at IS NULL`

const duplicateCollection = "A collection with this name already exists"

const collectionColumns = `c.id, c.name, c.created_at, c.updated_at,
	(SELECT count(*) FROM collection_items i` + collectionAccount + `
		WHERE i.collection_id = c.id AND i.account_id = a.id)`

func scanCollection(row rowScanner) (models.Collection, error) {
	var c models.Collection
	err := row.Scan(&c.ID, &c.Name, &c.CreatedAt, &c.UpdatedAt, &c.ItemCount)
	return c, translateNotFound("collections", err)
}

func (r *CollectionRepository) List(ctx context.Context, ws uuid.UUID) ([]models.Collection, error) {
	rows, err := r.queryContext(ctx, `SELECT `+collectionColumns+` FROM collections c
		WHERE c.workspace_id = $1 ORDER BY lower(c.name), c.id`, ws)
	if err != nil {
		return nil, err
	}
	return collectRows(rows, scanCollection)
}

func (r *CollectionRepository) Get(ctx context.Context, ws, id uuid.UUID) (models.Collection, error) {
	return scanCollection(r.queryRowContext(ctx, `SELECT `+collectionColumns+` FROM collections c
		WHERE c.workspace_id = $1 AND c.id = $2`, ws, id))
}

func (r *CollectionRepository) Create(ctx context.Context, ws, user uuid.UUID, name string) (models.Collection, error) {
	c, err := scanCollection(r.queryRowContext(ctx, `INSERT INTO collections (workspace_id, name, created_by)
		VALUES ($1, $2, $3) RETURNING id, name, created_at, updated_at, 0`, ws, name, user))
	return c, translateDuplicate(err, duplicateCollection)
}

func (r *CollectionRepository) Rename(ctx context.Context, ws, id uuid.UUID, name string) error {
	res, err := r.execContext(ctx, `UPDATE collections SET name = $3, updated_at = now()
		WHERE workspace_id = $1 AND id = $2`, ws, id, name)
	if err != nil {
		return translateDuplicate(err, duplicateCollection)
	}
	return requireAffected(res, "collection")
}

func (r *CollectionRepository) Delete(ctx context.Context, ws, id uuid.UUID) error {
	res, err := r.execContext(ctx, `DELETE FROM collections WHERE workspace_id = $1 AND id = $2`, ws, id)
	if err != nil {
		return err
	}
	return requireAffected(res, "collection")
}

func (r *CollectionRepository) Items(ctx context.Context, ws, id uuid.UUID, p ListParams) ([]models.CollectionItem, error) {
	rows, err := r.queryContext(ctx, `SELECT i.id, i.account_id, COALESCE(NULLIF(a.account_email, ''), a.display_name), p.slug,
		i.file_id, i.key, i.name, i.mime_type, i.size_bytes, i.is_folder, i.created_at
		FROM collections c JOIN collection_items i ON i.collection_id = c.id`+collectionAccount+`
		WHERE i.account_id = a.id AND c.workspace_id = $1 AND c.id = $2 ORDER BY i.id DESC LIMIT $3 OFFSET $4`, ws, id, p.Limit, p.Offset)
	if err != nil {
		return nil, err
	}
	return collectRows(rows, func(row rowScanner) (i models.CollectionItem, err error) {
		err = row.Scan(&i.ID, &i.AccountID, &i.AccountName, &i.ProviderSlug, &i.FileID, &i.Key, &i.Name, &i.MimeType, &i.SizeBytes, &i.IsFolder, &i.CreatedAt)
		return i, err
	})
}

// AddItem requires the collection and a connected account in the same
// workspace. Adding a file again refreshes its snapshot.
func (r *CollectionRepository) AddItem(ctx context.Context, ws, id uuid.UUID, i models.CollectionItem) (item uuid.UUID, err error) {
	err = r.queryRowContext(ctx, `INSERT INTO collection_items
			(collection_id, account_id, file_id, key, name, mime_type, size_bytes, is_folder)
		SELECT c.id, a.id, $4, $5, $6, $7, $8, $9
		FROM collections c`+collectionAccount+`
		WHERE c.workspace_id = $1 AND c.id = $2 AND a.id = $3
		ON CONFLICT (collection_id, account_id, md5(CASE WHEN file_id <> '' THEN 'id:' || file_id ELSE 'key:' || key END))
		DO UPDATE SET key = EXCLUDED.key, name = EXCLUDED.name, mime_type = EXCLUDED.mime_type,
			size_bytes = EXCLUDED.size_bytes, is_folder = EXCLUDED.is_folder
		RETURNING id`, ws, id, i.AccountID, i.FileID, i.Key, i.Name, i.MimeType, i.SizeBytes, i.IsFolder).Scan(&item)
	return item, translateNotFound("collections", err)
}

func (r *CollectionRepository) RemoveItem(ctx context.Context, ws, id, item uuid.UUID) error {
	res, err := r.execContext(ctx, `DELETE FROM collection_items i USING collections c
		WHERE c.id = i.collection_id AND c.workspace_id = $1 AND c.id = $2 AND i.id = $3`, ws, id, item)
	if err != nil {
		return err
	}
	return requireAffected(res, "collection item")
}
