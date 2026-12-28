package handlers

import (
	"cmp"
	"context"
	"crypto/md5"
	"database/sql"
	"encoding/hex"
	"errors"
	"hash"
	"io"
	"sync"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

const (
	virtualLease   = 15 * time.Minute // a blob being written is alive this long
	virtualUnclear = time.Hour        // wait before removing bytes that may still arrive
	virtualTimeout = 6 * time.Hour
)

var errVirtualLost = errors.New("virtual pool write was given up before it finished")

// virtualBody hashes one attempt. A transport can still read the body after it
// returned an error, so stop fences it off before the body is used again.
type virtualBody struct {
	mu      sync.Mutex
	r       io.Reader
	sum     hash.Hash
	n, size int64
	stopped bool
}

func (b *virtualBody) Read(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.stopped {
		return 0, io.ErrClosedPipe
	}
	if b.n == b.size {
		return 0, io.EOF
	}
	n, err := b.r.Read(p[:min(int64(len(p)), b.size-b.n)])
	b.sum.Write(p[:n])
	b.n += int64(n)
	if err == io.EOF && b.n < b.size {
		err = io.ErrUnexpectedEOF
	}
	return n, err
}

// stop reports whether exactly size bytes were read and nothing follows.
func (b *virtualBody) stop() bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.stopped = true
	if b.n != b.size {
		return false
	}
	n, err := io.ReadFull(b.r, make([]byte, 1))
	return n == 0 && err == io.EOF
}

func (b *virtualBody) md5() string { return hex.EncodeToString(b.sum.Sum(nil)) }

type virtualUpload struct {
	key, contentType string
	size, ruleSize   int64
	prefer           uuid.UUID // account of the earlier parts
}

// store writes one verified blob. It stays in state writing until the caller
// links it. Another account is tried only after a definite refusal.
func (e *virtualEngine) store(ctx context.Context, r io.Reader, u virtualUpload) (uuid.UUID, string, error) {
	if u.size < 0 || r == nil {
		return uuid.Nil, "", connectors.ErrInvalidPath
	}
	ctx, cancel := context.WithTimeout(ctx, virtualTimeout)
	defer cancel()
	seeker, _ := r.(io.Seeker)
	var start int64
	if seeker != nil {
		var err error
		if start, err = seeker.Seek(0, io.SeekCurrent); err != nil {
			seeker = nil
		}
	}
	var tried []uuid.UUID
	for {
		id := uuid.New()
		t, err := e.reserve(ctx, id, u, tried)
		if err != nil {
			return uuid.Nil, "", virtualFailure(err)
		}
		body := &virtualBody{r: r, size: u.size, sum: md5.New()}
		sent, err := e.send(ctx, t, id, body, u)
		if err == nil {
			virtualRefusals.Delete(t.Account)
			return id, body.md5(), nil
		}
		if sent {
			virtualCool(t, err)
		}
		again := virtualRejected(err) || !sent && (virtualFull(err) || errors.Is(err, connectors.ErrPoolUnavailable))
		if !again && sent {
			e.discard(ctx, id, virtualUnclear)
		} else if dropErr := e.drop(ctx, id); dropErr != nil { // the lease expires instead
			e.app.Logger.Warn("virtual pool write not cleared", "blob", id, "error", dropErr)
		}
		if !again || ctx.Err() != nil {
			return uuid.Nil, "", virtualFailure(err)
		}
		if body.n > 0 {
			if seeker == nil {
				return uuid.Nil, "", virtualFailure(err)
			}
			if _, seekErr := seeker.Seek(start, io.SeekStart); seekErr != nil {
				return uuid.Nil, "", seekErr
			}
		}
		tried, u.prefer = append(tried, t.Account), uuid.Nil
	}
}

func (e *virtualEngine) reserve(ctx context.Context, id uuid.UUID, u virtualUpload, tried []uuid.UUID) (virtualTarget, error) {
	need := virtualNeed{ID: id, Key: u.key, Bytes: u.size, RuleSize: u.ruleSize, Account: u.prefer, Tried: tried}
	need.Save = func(ctx context.Context, tx *sql.Tx, t virtualTarget) error {
		_, err := tx.ExecContext(ctx, `INSERT INTO virtual_blobs(id,pool_id,account_id,owner,size,retry_at)
 VALUES($1,$2,$3,$4,$5,clock_timestamp()+make_interval(secs=>$6))`, id, e.pool, t.Account, t.Owner, u.size, virtualLease.Seconds())
		return err
	}
	t, err := e.place(ctx, need)
	if need.Account != uuid.Nil && (virtualFull(err) || errors.Is(err, connectors.ErrPoolUnavailable)) {
		need.Account = uuid.Nil
		t, err = e.place(ctx, need)
	}
	return t, err
}

// send uploads and verifies one blob. sent is false when no request was made.
func (e *virtualEngine) send(ctx context.Context, t virtualTarget, id uuid.UUID, body *virtualBody, u virtualUpload) (sent bool, err error) {
	defer e.keep(ctx, id)()
	if err = virtualConfirm(ctx, e.app, e.ws, e.pool, id); err != nil {
		return false, err
	}
	obj, err := t.Conn.PutObject(ctx, virtualName(id), body, u.size, u.contentType)
	complete := body.stop()
	switch {
	case err != nil && (virtualRejected(err) || !complete || ctx.Err() != nil):
		return true, err
	case !complete:
		return true, io.ErrUnexpectedEOF
	case err != nil || obj.ETag != body.md5():
		// The answer was lost, or the provider reports no MD5: read it back.
		// A "not found" here is no refusal, the file may still appear.
		if e.verify(ctx, t, id, body) != nil {
			return true, cmp.Or(ctx.Err(), error(connectors.ErrPoolUnavailable))
		}
	}
	// On failure the hold only lasts longer than needed.
	_ = virtualWritten(ctx, e.app, id)
	return true, nil
}

func (e *virtualEngine) verify(ctx context.Context, t virtualTarget, id uuid.UUID, want *virtualBody) error {
	r, _, err := t.Conn.GetObject(ctx, virtualName(id))
	if err != nil {
		return err
	}
	defer r.Close()
	sum := md5.New()
	n, err := io.Copy(sum, io.LimitReader(r, want.size+1))
	if err != nil {
		return err
	}
	if n != want.size || hex.EncodeToString(sum.Sum(nil)) != want.md5() {
		return connectors.ErrPoolUnavailable
	}
	return nil
}

// keep renews the lease and the capacity hold until the returned stop is called.
func (e *virtualEngine) keep(ctx context.Context, id uuid.UUID) func() {
	ctx, cancel := context.WithCancel(ctx)
	go func() {
		ticker := time.NewTicker(virtualLease / 5)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
			// Without a renewal the blob expires and can no longer be linked.
			_, err := e.app.DB.ExecContext(ctx, `UPDATE virtual_blobs SET retry_at=clock_timestamp()+make_interval(secs=>$2) WHERE id=$1 AND state='writing'`, id, virtualLease.Seconds())
			if err = errors.Join(err, virtualExtend(ctx, e.app, id)); err != nil && ctx.Err() == nil {
				e.app.Logger.Warn("virtual pool write lease not renewed", "blob", id, "error", err)
			}
		}
	}()
	return cancel
}

// PutObject creates or replaces the file. The old content stays until the new
// one is stored, verified and linked.
func (e *virtualEngine) PutObject(ctx context.Context, key string, r io.Reader, size int64, contentType string) (connectors.Object, error) {
	return e.put(ctx, key, r, size, contentType, uuid.NullUUID{}, true)
}

// CreateObject never replaces a file. A repeated call with the same token
// returns the file that the first call stored.
func (e *virtualEngine) CreateObject(ctx context.Context, key string, r io.Reader, size int64, contentType, token string) (connectors.Object, error) {
	var id uuid.NullUUID
	if token != "" {
		parsed, err := uuid.Parse(token)
		if err != nil {
			return connectors.Object{}, connectors.ErrInvalidPath
		}
		id = uuid.NullUUID{UUID: parsed, Valid: true}
	}
	return e.put(ctx, key, r, size, contentType, id, false)
}

func (o virtualObject) created(token uuid.NullUUID) (connectors.Object, error) {
	if token.Valid && o.token == token {
		return o.Object, nil
	}
	return connectors.Object{}, connectors.ErrCollision
}

func (e *virtualEngine) put(ctx context.Context, key string, r io.Reader, size int64, contentType string, token uuid.NullUUID, replace bool) (connectors.Object, error) {
	if err := virtualKey(key); err != nil {
		return connectors.Object{}, err
	}
	if !replace { // refuse before the upload. The commit below decides.
		if o, err := e.find(ctx, e.app.DB, key); err == nil {
			return o.created(token)
		} else if !errors.Is(err, connectors.ErrMissing) {
			return connectors.Object{}, err
		}
	}
	next := virtualObject{id: uuid.New(), token: token}
	contentType = virtualType(contentType)
	next.Key, next.Size, next.ContentType = key, size, contentType
	var blob uuid.UUID
	if size == 0 && r != nil { // an empty file needs no storage
		body := &virtualBody{r: r, sum: md5.New()}
		if !body.stop() {
			return connectors.Object{}, io.ErrUnexpectedEOF
		}
		next.ETag = body.md5()
	} else {
		var err error
		if blob, next.ETag, err = e.store(ctx, r, virtualUpload{key: key, contentType: contentType, size: size}); err != nil {
			return connectors.Object{}, err
		}
	}
	var old []uuid.UUID
	var taken *virtualObject
	err := e.tx(ctx, func(ctx context.Context, tx *sql.Tx) (err error) {
		if old, taken, err = e.link(ctx, tx, &next, replace); err != nil || taken != nil || blob == uuid.Nil {
			return err
		}
		return virtualLinked(tx.ExecContext(ctx, `UPDATE virtual_blobs SET state='stored',object_id=$3 WHERE pool_id=$1 AND id=$2 AND state='writing'`, e.pool, blob, next.id))
	})
	if err != nil || taken != nil {
		e.reap(ctx, e.discard(ctx, blob, 0)) // no effect on a linked blob
		if err != nil && !e.committed(ctx, next.id) {
			return connectors.Object{}, err
		}
		if taken != nil {
			return taken.created(token)
		}
	}
	e.reap(ctx, old)
	next.ID = next.id.String()
	return next.Object, nil
}

// link puts the index row in place. taken is the file that blocks a create.
func (e *virtualEngine) link(ctx context.Context, tx *sql.Tx, next *virtualObject, replace bool) (old []uuid.UUID, taken *virtualObject, err error) {
	if err = e.lockKey(ctx, tx, next.Key); err != nil {
		return nil, nil, err
	}
	now, err := e.find(ctx, tx, next.Key)
	if err == nil && !replace {
		return nil, &now, nil
	}
	if err == nil {
		old, err = e.detach(ctx, tx, now.id)
	}
	if err != nil && !errors.Is(err, connectors.ErrMissing) {
		return nil, nil, err
	}
	return old, nil, tx.QueryRowContext(ctx, `INSERT INTO virtual_objects(id,pool_id,key,size,etag,content_type,token) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING created_at`,
		next.id, e.pool, next.Key, next.Size, next.ETag, next.ContentType, next.token).Scan(&next.LastModified)
}

func virtualLinked(res sql.Result, err error) error {
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil || n == 1 {
		return err
	}
	return errVirtualLost
}

// committed settles a commit whose answer was lost.
func (e *virtualEngine) committed(ctx context.Context, object uuid.UUID) (ok bool) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	err := e.app.DB.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM virtual_objects WHERE pool_id=$1 AND id=$2)", e.pool, object).Scan(&ok)
	return err == nil && ok
}
