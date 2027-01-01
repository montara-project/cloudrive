package handlers

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

// virtualEngine is the Connector of one virtual pool. The database maps keys
// to blobs. Each blob is one provider file with a name that is never reused,
// so no retry or late answer can touch the bytes of another write.
type virtualEngine struct {
	session  *virtualSession // set only on a request-local copy for browser uploads
	app      *app.Application
	ws, pool uuid.UUID
	place    func(context.Context, virtualNeed) (virtualTarget, error)
	open     func(context.Context, uuid.UUID) (virtualTarget, error)
}

var _ connectors.Connector = (*virtualEngine)(nil)

// VirtualConnector opens a virtual pool of the workspace. The result also has
// CreateObject, which never replaces a file.
func VirtualConnector(ctx context.Context, a *app.Application, ws, poolID uuid.UUID) (connectors.Connector, error) {
	err := a.DB.QueryRowContext(ctx, `SELECT p.id FROM virtual_pools p JOIN workspaces w ON w.id=p.workspace_id
 WHERE p.id=$1 AND p.workspace_id=$2 AND w.deleted_at IS NULL`, poolID, ws).Scan(new(uuid.UUID))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, apperr.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return newVirtualEngine(a, ws, poolID), nil
}

func newVirtualEngine(a *app.Application, ws, pool uuid.UUID) *virtualEngine {
	return &virtualEngine{app: a, ws: ws, pool: pool,
		place: func(ctx context.Context, need virtualNeed) (virtualTarget, error) {
			return virtualPlace(ctx, a, ws, pool, need)
		},
		open: func(ctx context.Context, account uuid.UUID) (virtualTarget, error) {
			return virtualOpen(ctx, a, ws, account)
		}}
}

func virtualName(blob uuid.UUID) string { return "cloudrive-" + blob.String() }

func virtualKey(key string) error {
	if key == "" || len(key) > 1024 || !utf8.ValidString(key) || strings.IndexFunc(key, unicode.IsControl) >= 0 {
		return connectors.ErrInvalidPath
	}
	return nil
}

func virtualType(contentType string) string {
	if contentType == "" || !utf8.ValidString(contentType) || strings.IndexFunc(contentType, unicode.IsControl) >= 0 {
		return "application/octet-stream"
	}
	return contentType
}

// virtualFailure keeps the errors that callers act on. It hides provider text,
// which can quote signed URLs. ErrMissing would read as a deleted file.
func virtualFailure(err error) error {
	for _, known := range []error{context.Canceled, context.DeadlineExceeded, io.ErrUnexpectedEOF, connectors.ErrDenied, connectors.ErrGoogleQuota, connectors.ErrPoolUnavailable} {
		if errors.Is(err, known) {
			return fmt.Errorf("virtual pool storage: %w", known)
		}
	}
	if virtualFull(err) {
		return err
	}
	if app := (*apperr.Error)(nil); errors.As(err, &app) {
		return err
	}
	return fmt.Errorf("virtual pool storage: %w", connectors.ErrPoolUnavailable)
}

func virtualFull(err error) bool {
	return errors.Is(err, ErrCapacityFull) || errors.Is(err, connectors.ErrPoolStorageFull)
}

type virtualObject struct {
	connectors.Object
	id    uuid.UUID
	token uuid.NullUUID
}

const virtualObjectColumns = "id,key,size,etag,content_type,token,created_at"

func scanVirtualObject(row interface{ Scan(...any) error }) (virtualObject, error) {
	var o virtualObject
	err := row.Scan(&o.id, &o.Key, &o.Size, &o.ETag, &o.ContentType, &o.token, &o.LastModified)
	o.ID = o.id.String()
	return o, err
}

func (e *virtualEngine) find(ctx context.Context, q poolExec, key string) (virtualObject, error) {
	o, err := scanVirtualObject(q.QueryRowContext(ctx, "SELECT "+virtualObjectColumns+" FROM virtual_objects WHERE pool_id=$1 AND key=$2", e.pool, key))
	if errors.Is(err, sql.ErrNoRows) {
		return o, fmt.Errorf("%w: %s", connectors.ErrMissing, key)
	}
	return o, err
}

func (e *virtualEngine) StatObject(ctx context.Context, key string) (connectors.Object, error) {
	if err := virtualKey(key); err != nil {
		return connectors.Object{}, err
	}
	o, err := e.find(ctx, e.app.DB, key)
	return o.Object, err
}

func (e *virtualEngine) GetObject(ctx context.Context, key string) (io.ReadCloser, connectors.Object, error) {
	if err := virtualKey(key); err != nil {
		return nil, connectors.Object{}, err
	}
	o, err := e.find(ctx, e.app.DB, key)
	if err != nil {
		return nil, o.Object, err
	}
	for {
		r, readErr := e.read(ctx, o)
		if readErr == nil {
			return r, o.Object, nil
		}
		// A replaced file loses its old bytes. Then read the new version.
		now, err := e.find(ctx, e.app.DB, key)
		if err != nil {
			return nil, connectors.Object{}, err
		}
		if now.id == o.id {
			return nil, connectors.Object{}, readErr
		}
		o = now
	}
}

type virtualPiece struct {
	id, account uuid.UUID
	owner       string
	size        int64
}

// virtualReader joins the blobs of one object and opens them one by one.
type virtualReader struct {
	ctx    context.Context
	e      *virtualEngine
	pieces []virtualPiece
	body   io.ReadCloser
	left   int64
	skip   int64 // bytes to leave out at the start of the next blob
}

func (e *virtualEngine) read(ctx context.Context, o virtualObject) (io.ReadCloser, error) {
	r, err := e.pieces(ctx, o)
	if err == nil && len(r.pieces) > 0 { // report an unreachable provider before any output
		err = r.next()
	}
	return r, err
}

func (e *virtualEngine) pieces(ctx context.Context, o virtualObject) (*virtualReader, error) {
	rows, err := e.app.DB.QueryContext(ctx, "SELECT id,account_id,owner,size FROM virtual_blobs WHERE pool_id=$1 AND object_id=$2 ORDER BY part", e.pool, o.id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	r, total := &virtualReader{ctx: ctx, e: e}, int64(0)
	for rows.Next() {
		var p virtualPiece
		if err = rows.Scan(&p.id, &p.account, &p.owner, &p.size); err != nil {
			return nil, err
		}
		total += p.size
		r.pieces = append(r.pieces, p)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if total != o.Size { // the file was replaced after it was looked up
		return nil, connectors.ErrPoolUnavailable
	}
	return r, nil
}

func (r *virtualReader) next() error {
	p := r.pieces[0]
	body, err := r.e.openBlob(r.ctx, p, r.skip)
	if err != nil {
		return err
	}
	r.pieces, r.body, r.left, r.skip = r.pieces[1:], body, p.size-r.skip, 0
	return nil
}

func (r *virtualReader) Read(b []byte) (int, error) {
	for r.left == 0 {
		if r.Close(); len(r.pieces) == 0 {
			return 0, io.EOF
		}
		if err := r.next(); err != nil {
			return 0, err
		}
	}
	if len(b) == 0 {
		return 0, nil
	}
	n, err := r.body.Read(b[:min(int64(len(b)), r.left)])
	r.left -= int64(n)
	if err == io.EOF {
		if err = nil; r.left > 0 { // never join a shortened blob with the next one
			err = io.ErrUnexpectedEOF
		}
	}
	return n, err
}

func (r *virtualReader) Close() error {
	if r.body == nil {
		return nil
	}
	err := r.body.Close()
	r.body = nil
	return err
}

// at opens the account of an existing blob. An account that now points at
// other storage must not be touched: there, a missing file proves nothing.
func (e *virtualEngine) at(ctx context.Context, id, account uuid.UUID, owner string) (virtualTarget, error) {
	t, err := e.open(ctx, account)
	if err == nil && t.Owner != owner {
		err = connectors.ErrPoolUnavailable
	}
	if err == nil && t.Provider == "dropbox" { // fills its cache, which else lists the whole folder
		_, err = t.Conn.StatObject(ctx, virtualName(id))
	}
	return t, err
}

func (e *virtualEngine) openBlob(ctx context.Context, p virtualPiece, from int64) (io.ReadCloser, error) {
	t, err := e.at(ctx, p.id, p.account, p.owner)
	var body io.ReadCloser
	if err == nil && from > 0 {
		body, _, err = connectors.ReadRange(ctx, t.Conn, virtualName(p.id), from, p.size-1, p.size)
	} else if err == nil {
		body, _, err = t.Conn.GetObject(ctx, virtualName(p.id))
	}
	if err != nil {
		e.app.Logger.Warn("virtual pool file unreadable", "blob", p.id, "account", p.account)
		return nil, virtualFailure(err)
	}
	return body, nil
}

// lockKey serializes all changes of one key across replicas.
func (e *virtualEngine) lockKey(ctx context.Context, tx *sql.Tx, key string) error {
	_, err := tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1,803))", e.pool.String()+key)
	return err
}

// detach removes the index row. The blobs then only wait for their deletion.
func (e *virtualEngine) detach(ctx context.Context, tx *sql.Tx, object uuid.UUID) ([]uuid.UUID, error) {
	old, err := virtualIDs(tx.QueryContext(ctx, `UPDATE virtual_blobs SET state='deleting',object_id=NULL,retry_at=clock_timestamp()
 WHERE pool_id=$1 AND object_id=$2 RETURNING id`, e.pool, object))
	if err == nil {
		_, err = tx.ExecContext(ctx, "DELETE FROM virtual_objects WHERE pool_id=$1 AND id=$2", e.pool, object)
	}
	return old, err
}

func virtualIDs(rows *sql.Rows, err error) (ids []uuid.UUID, _ error) {
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id uuid.UUID
		if err = rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// DeleteObject hides the file at once. The provider files follow, now or later.
func (e *virtualEngine) DeleteObject(ctx context.Context, key string) error {
	if err := virtualKey(key); err != nil {
		return err
	}
	var old []uuid.UUID
	err := e.tx(ctx, func(ctx context.Context, tx *sql.Tx) error {
		if err := e.lockKey(ctx, tx, key); err != nil {
			return err
		}
		o, err := e.find(ctx, tx, key)
		if err == nil {
			old, err = e.detach(ctx, tx, o.id)
		}
		return err
	})
	if err == nil {
		e.reap(ctx, old)
	}
	return err
}

// tx outlives a canceled request, since provider work already happened.
func (e *virtualEngine) tx(ctx context.Context, fn func(context.Context, *sql.Tx) error) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	defer cancel()
	tx, err := e.app.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = fn(ctx, tx); err != nil {
		return err
	}
	return tx.Commit()
}
