package handlers

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

// Google needs multiples of 256 KiB. One chunk per write stays in memory, so
// files up to this size can change accounts without reading the body again.
const sharedChunkSize = 8 << 20

// errSharedBusy means that another write of this key may still be running.
var errSharedBusy = fmt.Errorf("another write of this key is running: %w", connectors.ErrPoolUnavailable)

// sharedWrite is one write by key. rewind returns the body from its start; it
// is nil for a stream that can be read only once.
type sharedWrite struct {
	key, mime string
	body      io.Reader
	size      int64
	token     uuid.UUID
	create    bool // refuse an existing key
	settle    bool // token may have been used by an earlier try
	rewind    func() io.Reader
}

// PutObject stores a new version, verifies it and then retires the old one.
func (p *sharedPool) PutObject(ctx context.Context, key string, r io.Reader, size int64, contentType string) (connectors.Object, error) {
	return p.write(ctx, sharedWrite{key: key, mime: contentType, body: r, size: size, token: uuid.New()})
}

// CreateObject never replaces anything. The same token returns the object an
// earlier try has stored.
func (p *sharedPool) CreateObject(ctx context.Context, key string, r io.Reader, size int64, contentType, token string) (connectors.Object, error) {
	id, err := uuid.Parse(token)
	if err != nil || id == uuid.Nil {
		return connectors.Object{}, connectors.ErrInvalidPath
	}
	return p.write(ctx, sharedWrite{key: key, mime: contentType, body: r, size: size, token: id, create: true, settle: true})
}

func (p *sharedPool) write(ctx context.Context, w sharedWrite) (connectors.Object, error) {
	dirs, name, err := sharedKey(w.key)
	if err != nil {
		return connectors.Object{}, err
	}
	for _, s := range append(slices.Clone(dirs), name) {
		if s != "" && !connectors.ValidPoolMediaName(s) {
			return connectors.Object{}, connectors.ErrInvalidPath
		}
	}
	in := poolUploadInput{Key: w.token, Name: name, Size: &w.size, Mime: w.mime}
	marker := name == ""
	if !marker && !in.valid() || marker && (w.create || w.size != 0) {
		return connectors.Object{}, connectors.ErrInvalidPath
	}
	root, srcs, err := p.open(ctx)
	if err != nil {
		return connectors.Object{}, err
	}
	if w.settle {
		if u, err := p.settleToken(ctx, w); err != nil || u != nil {
			return p.result(w.key, u, err)
		}
	}
	folder, err := p.ensureFolder(ctx, root, srcs, dirs)
	if err != nil {
		return connectors.Object{}, err
	}
	if marker {
		return sharedObject(w.key, connectors.PoolFile{ID: folder}), nil
	}
	if err := p.settleName(ctx, folder, name); err != nil {
		return connectors.Object{}, err
	}
	// Anything finished after this moment makes insert refuse the name.
	checked, err := p.uploads.now(ctx)
	if err != nil {
		return connectors.Object{}, err
	}
	v, err := p.lookup(ctx, srcs, folder, name, false)
	if err != nil {
		return connectors.Object{}, err
	}
	old := append(v.stale, v.seen...)
	if w.create && len(old) > 0 {
		return connectors.Object{}, connectors.ErrCollision
	}
	if len(v.seen) > 0 {
		if err := p.replaceable(ctx, srcs, v); err != nil {
			return connectors.Object{}, err
		}
	}
	replaces := make([]string, len(old))
	for i, f := range old {
		replaces[i] = f.ID
	}
	u, err := p.begin(ctx, w, in, folder, replaces, checked)
	if err != nil {
		return connectors.Object{}, err
	}
	u, err = p.pump(ctx, u, w)
	obj, err := p.result(w.key, u, err)
	if err != nil {
		return obj, err
	}
	// The new version already counts. What stays here is hidden, and the next
	// write or delete of this key tries again.
	for _, id := range replaces {
		_ = p.discard(ctx, srcs, folder, id)
	}
	p.expire(ctx, folder)
	return obj, nil
}

// replaceable proves before the first byte that the old file can be retired.
func (p *sharedPool) replaceable(ctx context.Context, srcs sharedMembers, v sharedVersions) error {
	f, err := v.one()
	if err != nil {
		return err
	}
	if strings.HasPrefix(f.MimeType, "application/vnd.google-apps.") { // a document, not bytes
		return connectors.ErrCollision
	}
	err = connectors.ErrDenied
	for _, s := range srcs.list {
		item, e := s.PoolMediaStat(ctx, f.ID)
		if e == nil && item.CanTrash {
			return nil
		}
		if s := poolErrorStatus(e); e != nil && s != "denied" && s != "missing" {
			err = e
		}
	}
	return err
}

func (p *sharedPool) begin(ctx context.Context, w sharedWrite, in poolUploadInput, folder string, replaces []string, checked time.Time) (*poolUpload, error) {
	sum := sha256.Sum256(fmt.Appendf(nil, "%s\n%d", w.key, w.size))
	u := &poolUpload{Pool: p.pool, User: p.user, Key: w.token, Hash: sum[:], Folder: folder, Name: in.Name, Size: w.size, Mime: in.Mime, State: "uploading", workspace: p.ws}
	created, err := p.uploads.insert(ctx, u, checked)
	if errors.Is(err, errPoolNameTaken) || err == nil && !created { // or the same token runs in parallel
		return nil, errSharedBusy
	}
	if err != nil {
		return nil, err
	}
	defer p.uploads.release(ctx, u)
	// No file can exist before place, so this need not be part of insert.
	if _, err = p.uploads.db.ExecContext(ctx, `UPDATE storage_pool_uploads SET replaces=$2::text[] WHERE id=$1`, u.ID, replaces); err != nil {
		return nil, err
	}
	return u, nil
}

// pump sends the body. Its error is final for this write, but an unknown
// result stays in the row and is settled by the next write.
func (p *sharedPool) pump(ctx context.Context, u *poolUpload, w sharedWrite) (*poolUpload, error) {
	chunk := make([]byte, min(w.size, sharedChunkSize))
	have, at := chunk[:0], int64(0) // have starts at offset at
	var failure error
	for tries := 0; u.State == "uploading"; {
		if u.Sent < at { // another account starts from the beginning
			if w.rewind == nil {
				failure = connectors.ErrPoolUnavailable
				break
			}
			w.body, have, at = w.rewind(), chunk[:0], 0
		}
		have, at = have[u.Sent-at:], u.Sent
		if len(have) == 0 && u.Session != "" {
			have = chunk[:min(sharedChunkSize, w.size-at)]
			if failure = readSharedChunk(w.body, have, at+int64(len(have)) == w.size); failure != nil {
				break
			}
		}
		next, err := p.step(ctx, u, func(ctx context.Context, u *poolUpload) error { return p.uploads.advance(ctx, u, have) })
		if next != nil {
			u = next
		}
		if err == nil {
			tries = 0
			continue
		}
		// advance asks Google what it has before it sends a chunk again.
		if tries++; tries > 4 || ctx.Err() != nil {
			failure = err
			break
		}
		select {
		case <-ctx.Done():
		case <-time.After(time.Second << tries):
		}
	}
	if failure == nil {
		return u, nil
	}
	// Stopping can still find the finished file.
	next, err := p.step(context.WithoutCancel(ctx), u, p.uploads.stop)
	if err != nil || next.State != "completed" {
		return nil, failure
	}
	return next, nil
}

func readSharedChunk(r io.Reader, chunk []byte, last bool) error {
	if _, err := io.ReadFull(r, chunk); err != nil {
		return fmt.Errorf("object body is incomplete: %w", err)
	}
	if last { // checked before the byte that creates the file
		if n, err := io.ReadFull(r, make([]byte, 1)); n > 0 || !errors.Is(err, io.EOF) {
			return errors.New("object body does not match its size")
		}
	}
	return nil
}

// step runs fn under the upload's lease and returns the stored state.
func (p *sharedPool) step(ctx context.Context, u *poolUpload, fn func(context.Context, *poolUpload) error) (*poolUpload, error) {
	ctx, cancel := context.WithTimeout(ctx, poolUploadTimeout)
	defer cancel()
	next, err := p.uploads.claim(ctx, u)
	if err == nil {
		err = fn(ctx, next)
		p.uploads.release(ctx, next)
		if err == nil {
			return next, nil
		}
	}
	stored, e := p.uploads.load(context.WithoutCancel(ctx), p.ws, uuid.Nil, p.pool, u.ID)
	if e != nil {
		return nil, errors.Join(err, e)
	}
	if stored.State != "uploading" {
		err = nil
	}
	return stored, err
}

// result turns a finished upload into an object or into its reason.
func (p *sharedPool) result(key string, u *poolUpload, err error) (connectors.Object, error) {
	if err != nil {
		return connectors.Object{}, err
	}
	switch {
	case u.State == "completed":
		return connectors.Object{ID: u.FileID, Key: key, Size: u.Size, ETag: u.FileID, ContentType: u.Mime, LastModified: u.FinishedAt.Time}, nil
	case u.Reason == "no_capacity":
		return connectors.Object{}, connectors.ErrPoolStorageFull
	case u.Reason == "access_denied":
		return connectors.Object{}, connectors.ErrDenied
	case u.Reason == "unconfirmed", u.Reason == "verification_failed":
		return connectors.Object{}, connectors.ErrPoolUploadUnclear
	}
	return connectors.Object{}, connectors.ErrPoolUnavailable
}

// settleToken returns the object an earlier try stored, or nil if that try
// surely left no file. Its row then gives the token free.
func (p *sharedPool) settleToken(ctx context.Context, w sharedWrite) (*poolUpload, error) {
	u, err := scanPoolUpload(p.uploads.db.QueryRowContext(ctx, `SELECT `+poolUploadColumns+` FROM storage_pool_uploads WHERE pool_id=$1 AND idempotency_key=$2`, p.pool, w.token))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	u.workspace = p.ws
	sum := sha256.Sum256(fmt.Appendf(nil, "%s\n%d", w.key, w.size))
	if !bytes.Equal(sum[:], u.Hash) {
		return nil, connectors.ErrCollision
	}
	if u.State == "uploading" {
		if u, err = p.step(ctx, u, p.uploads.stop); err != nil {
			return nil, err
		}
	}
	if u.State == "completed" {
		if obj, err := p.StatObject(ctx, w.key); err != nil || obj.ID != u.FileID {
			// Moved, renamed or replaced since. Writing again could duplicate it.
			return nil, errors.Join(connectors.ErrCollision, err)
		}
		return u, nil
	}
	if u.publicFile() != "" {
		return nil, connectors.ErrPoolUploadUnclear
	}
	_, err = p.uploads.db.ExecContext(ctx, `UPDATE storage_pool_uploads SET idempotency_key=uuidv7() WHERE id=$1 AND state<>'uploading'`, u.ID)
	return nil, err
}

// settleName finishes writes of this name that stopped after their last byte.
func (p *sharedPool) settleName(ctx context.Context, folder, name string) error {
	rows, err := p.uploads.db.QueryContext(ctx, `SELECT `+poolUploadColumns+` FROM storage_pool_uploads
 WHERE pool_id=$1 AND folder_id=$2 AND name=$3 AND state='uploading' AND final_md5<>'' AND lease_until<now() AND replaces IS NOT NULL AND updated_at<now()-interval '1 minute'`, p.pool, folder, name)
	if err != nil {
		return err
	}
	defer rows.Close()
	var open []*poolUpload
	for rows.Next() {
		u, err := scanPoolUpload(rows)
		if err != nil {
			return err
		}
		u.workspace = p.ws
		open = append(open, u)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, u := range open {
		if _, err := p.step(ctx, u, p.uploads.stop); err != nil {
			return err
		}
	}
	return nil
}

// ensureFolder creates missing folders. Drive accepts two folders with one
// name, so one lock per parent covers the check and the creation.
func (p *sharedPool) ensureFolder(ctx context.Context, root string, srcs sharedMembers, dirs []string) (string, error) {
	for _, name := range dirs {
		id, err := p.folder(ctx, root, srcs, []string{name})
		if errors.Is(err, connectors.ErrMissing) {
			id, err = p.createFolder(ctx, root, srcs, name)
		}
		if err != nil {
			return "", err
		}
		root = id
	}
	return root, nil
}

func (p *sharedPool) createFolder(ctx context.Context, parent string, srcs sharedMembers, name string) (id string, err error) {
	ctx, cancel := context.WithTimeout(ctx, poolGoogleTimeout)
	defer cancel()
	for {
		tx, err := p.uploads.db.BeginTx(ctx, nil)
		if err != nil {
			return "", err
		}
		var locked bool
		err = tx.QueryRowContext(ctx, `SELECT pg_try_advisory_xact_lock(hashtext('storage_pool_folder:'||$1))`, parent).Scan(&locked)
		if err == nil && locked {
			defer tx.Rollback()
			break
		}
		tx.Rollback() // waiting must not hold a connection
		if err != nil {
			return "", err
		}
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		case <-time.After(100 * time.Millisecond):
		}
	}
	if id, err = p.folder(ctx, parent, srcs, []string{name}); !errors.Is(err, connectors.ErrMissing) {
		return id, err
	}
	err = connectors.ErrDenied
	for _, s := range srcs.list {
		if !s.canAdd {
			continue
		}
		f, e := s.PoolMediaCreateFolder(ctx, parent, name)
		if e == nil {
			p.expire(ctx, parent)
			return f.ID, nil
		}
		if s := poolErrorStatus(e); s != "denied" && s != "missing" || errors.Is(e, connectors.ErrCollision) {
			return "", e
		}
	}
	return "", err
}
