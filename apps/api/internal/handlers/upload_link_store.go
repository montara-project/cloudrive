package handlers

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"time"

	"cloudrive/api/internal/lib/apperr"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
)

// uploadLink is a public link that only accepts files for one pool folder.
type uploadLink struct {
	ID           uuid.UUID `json:"id"`
	Workspace    uuid.UUID `json:"-"`
	Pool         uuid.UUID `json:"-"`
	Folder       string    `json:"folder_id"`
	Name         string    `json:"name"`
	MaxFiles     int       `json:"max_files"`
	MaxFileSize  int64     `json:"max_file_size"`
	AllowedTypes []string  `json:"allowed_types"`
	FileCount    int       `json:"file_count"`
	CreatedAt    time.Time `json:"created_at"`
	ExpiresAt    time.Time `json:"expires_at"`
	creator      uuid.UUID
}

// A slot counts while its upload may still create, or has created, a file.
// Without an upload yet it is held for longer than one create request lasts.
const uploadLinkSlots = `SELECT count(*) FROM upload_link_files f
 LEFT JOIN storage_pool_uploads u ON u.pool_id=l.pool_id AND u.user_id=l.created_by AND u.idempotency_key=f.id
 WHERE f.link_id=l.id AND CASE WHEN u.id IS NULL THEN f.created_at>now()-interval '5 minutes'
 ELSE u.state IN ('uploading','completed') OR u.reason IN ('unconfirmed','verification_failed') END`

const uploadLinkColumns = `l.id,l.workspace_id,l.pool_id,l.folder_id,l.name,l.max_files,l.max_file_size,l.allowed_types,(` + uploadLinkSlots + `),l.created_at,l.expires_at,l.created_by`

func scanUploadLink(row interface{ Scan(...any) error }) (l uploadLink, err error) {
	err = row.Scan(&l.ID, &l.Workspace, &l.Pool, &l.Folder, &l.Name, &l.MaxFiles, &l.MaxFileSize, pgtype.NewMap().SQLScanner(&l.AllowedTypes), &l.FileCount, &l.CreatedAt, &l.ExpiresAt, &l.creator)
	return
}

type uploadLinks struct{ db *sql.DB }

func (s uploadLinks) create(ctx context.Context, l uploadLink, token string, days int) (uploadLink, error) {
	digest := sha256.Sum256([]byte(token))
	return scanUploadLink(s.db.QueryRowContext(ctx, `WITH l AS (INSERT INTO upload_links(workspace_id,pool_id,folder_id,name,token_hash,max_files,max_file_size,allowed_types,created_by,expires_at)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,now()+$10*interval '24 hours') RETURNING *) SELECT `+uploadLinkColumns+` FROM l`,
		l.Workspace, l.Pool, l.Folder, l.Name, digest[:], l.MaxFiles, l.MaxFileSize, l.AllowedTypes, l.creator, days))
}

// This also ends a link whose creator can no longer manage pools, because its
// uploads run with that person's access.
const activeUploadLink = `SELECT ` + uploadLinkColumns + ` FROM upload_links l
 JOIN storage_pools p ON p.id=l.pool_id AND p.workspace_id=l.workspace_id
 JOIN workspaces w ON w.id=l.workspace_id AND w.deleted_at IS NULL
 JOIN organizations o ON o.id=w.organization_id AND o.deleted_at IS NULL
 WHERE l.revoked_at IS NULL AND l.expires_at>clock_timestamp()
 AND EXISTS(SELECT FROM organization_members m WHERE m.organization_id=o.id AND m.user_id=l.created_by AND m.role IN ('owner','admin'))`

func (s uploadLinks) find(ctx context.Context, token string) (uploadLink, error) {
	digest := sha256.Sum256([]byte(token))
	l, err := scanUploadLink(s.db.QueryRowContext(ctx, activeUploadLink+` AND l.token_hash=$1`, digest[:]))
	if errors.Is(err, sql.ErrNoRows) {
		err = apperr.ErrNotFound
	}
	return l, err
}

// permit reports whether the link of a reserved file still accepts it.
func (s uploadLinks) permit(ctx context.Context, q poolExec, file uuid.UUID) error {
	l, err := scanUploadLink(q.QueryRowContext(ctx, activeUploadLink+` AND l.id=(SELECT link_id FROM upload_link_files WHERE id=$1)`, file))
	if errors.Is(err, sql.ErrNoRows) {
		return apperr.ErrNotFound
	}
	if err == nil && l.FileCount > l.MaxFiles { // the count includes this file
		return errUploadLinkFull
	}
	return err
}

func (s uploadLinks) list(ctx context.Context, ws, pool uuid.UUID) ([]uploadLink, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+uploadLinkColumns+` FROM upload_links l
 WHERE l.workspace_id=$1 AND l.pool_id=$2 AND l.revoked_at IS NULL AND l.expires_at>now() ORDER BY l.expires_at,l.id`, ws, pool)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	links := []uploadLink{}
	for rows.Next() {
		l, err := scanUploadLink(rows)
		if err != nil {
			return nil, err
		}
		links = append(links, l)
	}
	return links, rows.Err()
}

func (s uploadLinks) revoke(ctx context.Context, ws, pool, id uuid.UUID) error {
	_, err := s.db.ExecContext(ctx, `UPDATE upload_links SET revoked_at=now() WHERE workspace_id=$1 AND pool_id=$2 AND id=$3 AND revoked_at IS NULL`, ws, pool, id)
	return err
}

var errUploadLinkFull = apperr.New(apperr.KindGone, "This link has received all the files it accepts")

// reserve takes a slot for one file and returns the name to store it under.
// The row lock makes parallel requests count one after another.
func (s uploadLinks) reserve(ctx context.Context, l uploadLink, id uuid.UUID, name string) (string, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, `SELECT FROM upload_links WHERE id=$1 FOR UPDATE`, l.ID); err != nil {
		return "", err
	}
	var used int
	if err = tx.QueryRowContext(ctx, `SELECT (`+uploadLinkSlots+` AND f.id<>$2) FROM upload_links l WHERE l.id=$1`, l.ID, id).Scan(&used); err != nil {
		return "", err
	}
	if used >= l.MaxFiles {
		return "", errUploadLinkFull
	}
	// A repeated request keeps the name chosen the first time.
	if err = tx.QueryRowContext(ctx, `INSERT INTO upload_link_files(id,link_id,name) VALUES($1,$2,$3)
 ON CONFLICT(id) DO UPDATE SET created_at=now() RETURNING name`, id, l.ID, name).Scan(&name); err != nil {
		return "", err
	}
	return name, tx.Commit()
}

func (s uploadLinks) rename(ctx context.Context, id uuid.UUID, name string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE upload_link_files SET name=$2 WHERE id=$1`, id, name)
	return err
}

// owns reports whether an upload was started through this link.
func (s uploadLinks) owns(ctx context.Context, l uploadLink, upload uuid.UUID) (ok bool, err error) {
	err = s.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM storage_pool_uploads u JOIN upload_link_files f ON f.id=u.idempotency_key
 WHERE u.id=$1 AND u.pool_id=$2 AND u.user_id=$3 AND f.link_id=$4)`, upload, l.Pool, l.creator, l.ID).Scan(&ok)
	return
}
