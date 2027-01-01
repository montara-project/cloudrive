package handlers

import (
	"context"
	"crypto/md5"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"math"
	"strings"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

// Every part is a blob of its own at a provider. Complete only links the
// parts, so uploads need no server disk and survive restarts.

func (e *virtualEngine) CreateMultipartUpload(ctx context.Context, key, contentType string) (connectors.MultipartInfo, error) {
	if err := virtualKey(key); err != nil {
		return connectors.MultipartInfo{}, err
	}
	id := uuid.New()
	_, err := e.app.DB.ExecContext(ctx, "INSERT INTO virtual_uploads(id,pool_id,key,content_type) VALUES($1,$2,$3,$4)", id, e.pool, key, virtualType(contentType))
	return connectors.MultipartInfo{UploadID: id.String()}, err
}

type virtualUploadRow struct {
	id     uuid.UUID
	result virtualObject // of a completed upload
	done   bool
}

func (e *virtualEngine) upload(ctx context.Context, q poolExec, key, uploadID, lock string) (virtualUploadRow, error) {
	var u virtualUploadRow
	var object uuid.NullUUID
	var completed sql.NullTime
	unknown := fmt.Errorf("multipart upload: %w", connectors.ErrMissing)
	id, err := uuid.Parse(uploadID)
	if err != nil {
		return u, unknown
	}
	err = q.QueryRowContext(ctx, `SELECT id,key,content_type,object_id,etag,size,completed_at FROM virtual_uploads
 WHERE pool_id=$1 AND id=$2 AND key=$3 AND expires_at>now() `+lock, e.pool, id, key).
		Scan(&u.id, &u.result.Key, &u.result.ContentType, &object, &u.result.ETag, &u.result.Size, &completed)
	if errors.Is(err, sql.ErrNoRows) {
		return u, unknown
	}
	u.done, u.result.LastModified = object.Valid, completed.Time
	if u.done {
		u.result.ID = object.UUID.String()
	}
	return u, err
}

func (e *virtualEngine) UploadPart(ctx context.Context, key, uploadID string, partNumber int, r io.Reader, size int64) (string, error) {
	if partNumber < 1 || partNumber > 10000 {
		return "", connectors.ErrInvalidPath
	}
	u, err := e.upload(ctx, e.app.DB, key, uploadID, "")
	if err == nil && u.done {
		err = fmt.Errorf("multipart upload: %w", connectors.ErrMissing)
	}
	if err != nil {
		return "", err
	}
	// One account for all parts, so that one lost account harms fewer files.
	var account uuid.NullUUID
	err = e.app.DB.QueryRowContext(ctx, "SELECT account_id FROM virtual_blobs WHERE upload_id=$1 ORDER BY part LIMIT 1", u.id).Scan(&account)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	// The total is unknown, but only large files are sent in parts.
	ruleSize := int64(math.MaxInt64)
	if e.session != nil {
		ruleSize = e.session.Size
	}
	blob, etag, err := e.store(ctx, r, virtualUpload{key: key, contentType: u.result.ContentType, size: size, ruleSize: ruleSize, prefer: account.UUID})
	if err != nil {
		return "", err
	}
	var old []uuid.UUID
	err = e.tx(ctx, func(ctx context.Context, tx *sql.Tx) error {
		u, err := e.upload(ctx, tx, key, uploadID, "FOR UPDATE")
		if err != nil {
			return err
		}
		if u.done {
			return fmt.Errorf("multipart upload: %w", connectors.ErrMissing)
		}
		old, err = virtualIDs(tx.QueryContext(ctx, `UPDATE virtual_blobs SET state='deleting',upload_id=NULL,retry_at=clock_timestamp() WHERE upload_id=$1 AND part=$2 RETURNING id`, u.id, partNumber))
		if err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, "UPDATE virtual_uploads SET expires_at=clock_timestamp()+interval '7 days' WHERE id=$1", u.id); err != nil {
			return err
		}
		if e.session != nil {
			e.session.parts = append(e.session.parts, connectors.CompletedPart{PartNumber: partNumber, ETag: etag})
			e.session.Sent += size
			if err = e.session.save(ctx, tx, "uploading"); err != nil {
				return err
			}
		}
		return virtualLinked(tx.ExecContext(ctx, `UPDATE virtual_blobs SET state='stored',upload_id=$3,part=$4,etag=$5 WHERE pool_id=$1 AND id=$2 AND state='writing'`, e.pool, blob, u.id, partNumber, etag))
	})
	if err != nil { // the client repeats the part, even if this one was linked
		e.reap(ctx, e.discard(ctx, blob, 0))
		return "", err
	}
	e.reap(ctx, old)
	return etag, nil
}

func (e *virtualEngine) CompleteMultipartUpload(ctx context.Context, key, uploadID string, parts []connectors.CompletedPart) (connectors.Object, error) {
	next := virtualObject{id: uuid.New()}
	var old []uuid.UUID
	var before *virtualObject
	err := e.tx(ctx, func(ctx context.Context, tx *sql.Tx) error {
		u, err := e.upload(ctx, tx, key, uploadID, "FOR UPDATE")
		if err != nil {
			return err
		}
		if u.done { // the first answer was lost
			before = &u.result
			return nil
		}
		next.Key, next.ContentType = key, u.result.ContentType
		numbers, err := e.assemble(ctx, tx, u.id, parts, &next)
		if err != nil {
			return err
		}
		var taken *virtualObject
		if old, taken, err = e.link(ctx, tx, &next, e.session == nil || e.session.Replace); err != nil {
			return err
		}
		if taken != nil {
			return connectors.ErrCollision
		}
		if e.session != nil {
			if next.Size != e.session.Size {
				return connectors.ErrInvalidPath
			}
			if err = e.session.save(ctx, tx, "completed"); err != nil {
				return err
			}
		}
		if _, err = tx.ExecContext(ctx, "UPDATE virtual_blobs SET object_id=$2,upload_id=NULL WHERE upload_id=$1 AND part=ANY($3::int[])", u.id, next.id, numbers); err != nil {
			return err
		}
		unused, err := e.free(ctx, tx, u.id)
		if err != nil {
			return err
		}
		old = append(old, unused...)
		_, err = tx.ExecContext(ctx, `UPDATE virtual_uploads SET object_id=$2,etag=$3,size=$4,completed_at=$5,expires_at=clock_timestamp()+interval '7 days' WHERE id=$1`,
			u.id, next.id, next.ETag, next.Size, next.LastModified)
		return err
	})
	if err != nil && !e.committed(ctx, next.id) {
		return connectors.Object{}, err
	}
	if before != nil {
		return before.Object, nil
	}
	e.reap(ctx, old)
	next.ID = next.id.String()
	return next.Object, nil
}

// assemble checks the client's list against the stored parts and sets the size
// and ETag of the whole file, in the form that S3 uses.
func (e *virtualEngine) assemble(ctx context.Context, tx *sql.Tx, upload uuid.UUID, parts []connectors.CompletedPart, o *virtualObject) ([]int, error) {
	rows, err := tx.QueryContext(ctx, "SELECT part,etag,size FROM virtual_blobs WHERE upload_id=$1", upload)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	type stored struct {
		etag string
		size int64
	}
	have := map[int]stored{}
	for rows.Next() {
		var n int
		var s stored
		if err = rows.Scan(&n, &s.etag, &s.size); err != nil {
			return nil, err
		}
		have[n] = s
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	sum, numbers := md5.New(), make([]int, 0, len(parts))
	for i, p := range parts {
		s, ok := have[p.PartNumber]
		if !ok || !strings.EqualFold(strings.Trim(p.ETag, `"`), s.etag) || i > 0 && p.PartNumber <= parts[i-1].PartNumber {
			return nil, fmt.Errorf("multipart part %d: %w", p.PartNumber, connectors.ErrInvalidPath)
		}
		raw, err := hex.DecodeString(s.etag)
		if err != nil {
			return nil, err
		}
		sum.Write(raw)
		o.Size += s.size
		numbers = append(numbers, p.PartNumber)
	}
	if len(numbers) == 0 {
		return nil, connectors.ErrInvalidPath
	}
	o.ETag = fmt.Sprintf("%x-%d", sum.Sum(nil), len(numbers))
	return numbers, nil
}

// free gives up all parts that still belong to the upload.
func (e *virtualEngine) free(ctx context.Context, tx *sql.Tx, upload uuid.UUID) ([]uuid.UUID, error) {
	return virtualIDs(tx.QueryContext(ctx, `UPDATE virtual_blobs SET state='deleting',upload_id=NULL,retry_at=clock_timestamp() WHERE upload_id=$1 RETURNING id`, upload))
}

func (e *virtualEngine) AbortMultipartUpload(ctx context.Context, key, uploadID string) error {
	var old []uuid.UUID
	err := e.tx(ctx, func(ctx context.Context, tx *sql.Tx) error {
		u, err := e.upload(ctx, tx, key, uploadID, "FOR UPDATE")
		if err != nil {
			return err
		}
		if u.done {
			return fmt.Errorf("multipart upload: %w", connectors.ErrMissing)
		}
		if e.session != nil {
			if err = e.session.save(ctx, tx, "canceled"); err != nil {
				return err
			}
		}
		if old, err = e.free(ctx, tx, u.id); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, "DELETE FROM virtual_uploads WHERE id=$1", u.id)
		return err
	})
	if err == nil {
		e.reap(ctx, old)
	}
	return err
}
