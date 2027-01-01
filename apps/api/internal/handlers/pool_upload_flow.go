package handlers

import (
	"context"
	"crypto/md5"
	"encoding"
	"encoding/hex"
	"errors"
	"hash"
	"slices"
	"time"

	"cloudrive/api/internal/lib/connectors"
)

// A pool has at most 50 members. The rest allows for expired sessions.
const maxPoolFailovers = 60

func failoverReason(err error) string {
	switch {
	case errors.Is(err, connectors.ErrPoolStorageFull):
		return "quota"
	case errors.Is(err, connectors.ErrDenied), errors.Is(err, connectors.ErrMissing):
		return "denied"
	case errors.Is(err, connectors.ErrPoolSessionGone):
		return "session_expired"
	case errors.Is(err, errPoolIneligible):
		return "ineligible"
	}
	return "unavailable"
}

func (h *poolUploads) finish(ctx context.Context, u *poolUpload, state, reason string) error {
	u.State, u.Reason = state, reason
	u.Session, u.HashState, u.Pending = "", nil, false
	if err := h.save(ctx, u, u.event("upload_"+state, reason)); err != nil {
		return err
	}
	u.logFinish()
	return nil
}

// place opens a session on the best remaining account. No content has been
// sent on a new session, so every start failure is safe to fail over.
func (h *poolUploads) place(ctx context.Context, u *poolUpload, targets poolUploadTargets, checked time.Time) error {
	for {
		a, err := h.reserve(ctx, u, targets, checked)
		if err != nil {
			return err
		}
		if a == nil && targets.Partial { // a rate-limited member may still have room
			return connectors.ErrGoogleQuota
		}
		if a == nil {
			return h.finish(ctx, u, "failed", u.exhausted(targets.Accounts))
		}
		var session string
		id, err := a.Source.PoolUploadID(ctx)
		if err == nil {
			session, err = a.Source.PoolUploadStart(ctx, connectors.PoolUploadSpec{FileID: id, FolderID: u.Folder, Name: u.Name, MimeType: u.Mime, Size: u.Size})
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if errors.Is(err, connectors.ErrGoogleQuota) { // a rate limit: same account, later
			return err
		}
		if err != nil {
			if err = h.leave(ctx, u, failoverReason(err), true); err != nil || u.State != "uploading" {
				return err
			}
			continue
		}
		if u.Session, err = h.seal([]byte(session)); err != nil {
			return err
		}
		u.FileID = id
		return h.save(ctx, u, u.event("upload_started", ""))
	}
}

// exhausted explains why no candidate is left.
func (u *poolUpload) exhausted(list []poolUploadAccount) string {
	for _, a := range list {
		if !slices.Contains(u.Tried, a.ID) {
			return "no_capacity"
		}
	}
	if u.Reason != "" { // set by leave
		return u.Reason
	}
	return "access_denied"
}

// leave detaches the upload from its account. The caller has established
// that this session cannot have created a file.
func (h *poolUploads) leave(ctx context.Context, u *poolUpload, reason string, exclude bool) error {
	event := u.event("upload_failover", reason)
	if exclude && u.Account.Valid {
		u.Tried = append(u.Tried, u.Account.UUID)
	}
	u.Session, u.FileID, u.FinalMD5, u.HashState, u.Sent, u.Pending = "", "", "", nil, 0, false
	u.Failovers++
	u.Reason = map[string]string{"quota": "no_capacity", "unavailable": "provider_error", "session_expired": "provider_error"}[reason]
	if err := h.save(ctx, u, event); err != nil {
		return err
	}
	poolUploadStats.add(&poolUploadStats.failovers)
	if u.Failovers >= maxPoolFailovers {
		return h.finish(ctx, u, "failed", "provider_error")
	}
	return nil
}

func (h *poolUploads) relocate(ctx context.Context, u *poolUpload) error {
	checked, err := h.now(ctx)
	if err != nil {
		return err
	}
	targets, err := h.gate.Candidates(ctx, u.workspace, u.User, u.Pool, u.Folder)
	if isNotFound(err) { // the folder left the pool
		return h.finish(ctx, u, "failed", "access_denied")
	}
	if err != nil {
		return err
	}
	return h.place(ctx, u, targets, checked)
}

func (h *poolUploads) moveOn(ctx context.Context, u *poolUpload, reason string, exclude bool) error {
	if err := h.leave(ctx, u, reason, exclude); err != nil || u.State != "uploading" {
		return err
	}
	return h.relocate(ctx, u)
}

// advance handles one chunk that starts at u.Sent. The caller holds the lease.
func (h *poolUploads) advance(ctx context.Context, u *poolUpload, chunk []byte) error {
	// Reading a slow chunk can outlast the link it came through.
	if h.links != nil {
		if err := h.links.permit(ctx, h.db, u.Key); err != nil {
			return err
		}
	}
	if u.Session == "" {
		return h.relocate(ctx, u)
	}
	src, session, err := h.open(ctx, u)
	if errors.Is(err, errPoolAccountStale) {
		if u.FinalMD5 != "" {
			return h.finish(ctx, u, "failed", "unconfirmed")
		}
		return h.moveOn(ctx, u, "disconnected", false)
	}
	if err != nil {
		return err
	}
	if u.Pending {
		// The answer to an earlier chunk was lost. Ask before sending again.
		p, err := src.PoolUploadStatus(ctx, session, u.Size)
		if err != nil {
			return h.rejected(ctx, u, src, session, err)
		}
		// This retry can be shorter than the chunk Google stored. Count it and
		// stay pending, so the next chunk asks again and catches up.
		if ahead := p.Offset - u.Sent; !p.Done && ahead > int64(len(chunk)) && ahead <= poolChunkMax {
			return h.count(ctx, u, chunk, true)
		}
		if p.Done || p.Offset != u.Sent {
			return h.accept(ctx, u, src, session, p, chunk)
		}
	}
	last := u.Sent+int64(len(chunk)) == u.Size
	if last || u.resumed {
		// The last byte creates the file, so prove the target live once more.
		var commit func()
		if last {
			sum, err := u.digest(chunk)
			if err != nil {
				return err
			}
			commit = func() { u.FinalMD5, u.Pending = hex.EncodeToString(sum.Sum(nil)), true }
		}
		if err := h.confirm(ctx, u, commit); errors.Is(err, errPoolIneligible) || errors.Is(err, connectors.ErrPoolStorageFull) {
			return h.rejected(ctx, u, src, session, err)
		} else if err != nil {
			return err
		}
	}
	if !last {
		u.Pending = true
		if err = h.save(ctx, u, nil); err != nil {
			return err
		}
	}
	p, err := src.PoolUploadSend(ctx, session, u.Sent, u.Size, chunk)
	if err != nil {
		return h.rejected(ctx, u, src, session, err)
	}
	return h.accept(ctx, u, src, session, p, chunk)
}

// confirm checks with Google that the folder is still inside the pool, that
// the same Google user may still add files to it and that the file still fits.
func (h *poolUploads) confirm(ctx context.Context, u *poolUpload, commit func()) error {
	checked, err := h.now(ctx)
	if err != nil {
		return err
	}
	targets, err := h.gate.Candidates(ctx, u.workspace, u.User, u.Pool, u.Folder)
	if isNotFound(err) {
		return errPoolIneligible
	}
	if err != nil {
		return err
	}
	if i := slices.IndexFunc(targets.Accounts, func(a poolUploadAccount) bool {
		return a.ID == u.Account.UUID && a.Epoch == u.Epoch.UUID && a.Identity == u.Identity
	}); i >= 0 {
		return h.recheck(ctx, u, &targets.Accounts[i], checked, commit)
	}
	if targets.Partial {
		return connectors.ErrGoogleQuota
	}
	return errPoolIneligible
}

// accept records what Google has stored, which can be less than was sent.
func (h *poolUploads) accept(ctx context.Context, u *poolUpload, src connectors.PoolUploadSource, session string, p connectors.PoolUploadProgress, chunk []byte) error {
	if p.Done {
		return h.verify(ctx, u, src)
	}
	n := p.Offset - u.Sent
	if n < 0 || n > int64(len(chunk)) { // the checksum can no longer follow this session
		return h.rejected(ctx, u, src, session, connectors.ErrPoolSessionGone)
	}
	return h.count(ctx, u, chunk[:n], false)
}

// count adds stored bytes to the checksum and the offset.
func (h *poolUploads) count(ctx context.Context, u *poolUpload, stored []byte, pending bool) error {
	sum, err := u.digest(stored)
	if err != nil {
		return err
	}
	if u.HashState, err = sum.(encoding.BinaryMarshaler).MarshalBinary(); err != nil {
		return err
	}
	u.Sent, u.Pending = u.Sent+int64(len(stored)), pending
	return h.save(ctx, u, nil)
}

func (u *poolUpload) digest(chunk []byte) (hash.Hash, error) {
	sum := md5.New() // Google reports MD5 for every binary file
	if u.HashState != nil {
		if err := sum.(encoding.BinaryUnmarshaler).UnmarshalBinary(u.HashState); err != nil {
			return nil, err
		}
	}
	sum.Write(chunk)
	return sum, nil
}

// rejected fails over only when no file can exist. Unclear answers keep the
// session, and the next chunk starts by asking Google what it has.
func (h *poolUploads) rejected(ctx context.Context, u *poolUpload, src connectors.PoolUploadSource, session string, cause error) error {
	gone := errors.Is(cause, connectors.ErrPoolSessionGone)
	if !gone && !errors.Is(cause, connectors.ErrPoolStorageFull) && !errors.Is(cause, connectors.ErrDenied) && !errors.Is(cause, connectors.ErrMissing) && !errors.Is(cause, connectors.ErrCollision) && !errors.Is(cause, errPoolIneligible) {
		return cause
	}
	stopped := src.PoolUploadStop(ctx, session)
	if u.FinalMD5 != "" {
		if stopped != nil && !errors.Is(stopped, connectors.ErrDenied) {
			return stopped
		}
		f, err := src.PoolUploadFile(ctx, u.FileID)
		switch {
		case err == nil:
			return h.compare(ctx, u, f)
		case gone, stopped != nil, errors.Is(err, connectors.ErrDenied):
			if err != nil && !errors.Is(err, connectors.ErrDenied) && !errors.Is(err, connectors.ErrMissing) {
				return err
			}
			return h.finish(ctx, u, "failed", "unconfirmed")
		case !errors.Is(err, connectors.ErrMissing):
			return err
		}
	}
	return h.moveOn(ctx, u, failoverReason(cause), !gone)
}

func (h *poolUploads) verify(ctx context.Context, u *poolUpload, src connectors.PoolUploadSource) error {
	f, err := src.PoolUploadFile(ctx, u.FileID)
	if errors.Is(err, connectors.ErrDenied) {
		return h.finish(ctx, u, "failed", "unconfirmed")
	}
	if err != nil { // still pending: the next request asks again
		return err
	}
	return h.compare(ctx, u, f)
}

func (h *poolUploads) compare(ctx context.Context, u *poolUpload, f connectors.PoolUploadedFile) error {
	want := connectors.PoolUploadedFile{ID: u.FileID, Name: u.Name, Parent: u.Folder, MD5: u.FinalMD5, OwnerID: u.Identity, Size: u.Size}
	if u.FinalMD5 == "" || f != want {
		return h.finish(ctx, u, "failed", "verification_failed")
	}
	u.Sent = u.Size
	return h.finish(ctx, u, "completed", "")
}

func (h *poolUploads) stop(ctx context.Context, u *poolUpload) error {
	if u.Session == "" {
		return h.finish(ctx, u, "canceled", "")
	}
	src, session, err := h.open(ctx, u)
	if err != nil && !errors.Is(err, errPoolAccountStale) {
		return err
	}
	if u.FinalMD5 == "" {
		if err == nil { // best effort: without its last byte the session cannot create a file
			_ = src.PoolUploadStop(ctx, session)
		}
		return h.finish(ctx, u, "canceled", "")
	}
	if err != nil {
		return h.finish(ctx, u, "failed", "unconfirmed")
	}
	if err = src.PoolUploadStop(ctx, session); err != nil && !errors.Is(err, connectors.ErrDenied) {
		return err
	}
	f, fileErr := src.PoolUploadFile(ctx, u.FileID)
	switch {
	case fileErr == nil:
		return h.compare(ctx, u, f)
	case err == nil && errors.Is(fileErr, connectors.ErrMissing):
		return h.finish(ctx, u, "canceled", "")
	case errors.Is(fileErr, connectors.ErrDenied), errors.Is(fileErr, connectors.ErrMissing):
		return h.finish(ctx, u, "failed", "unconfirmed")
	}
	return fileErr
}

func (h *poolUploads) open(ctx context.Context, u *poolUpload) (connectors.PoolUploadSource, string, error) {
	src, err := h.gate.Account(ctx, u.workspace, u.User, u.Pool, u.Account.UUID, u.Epoch.UUID)
	if err != nil {
		return nil, "", err
	}
	session, err := h.unseal(u.Session)
	return src, string(session), err
}

func (h *poolUploads) now(ctx context.Context) (t time.Time, err error) {
	err = h.db.QueryRowContext(ctx, "SELECT clock_timestamp()").Scan(&t)
	return t, err
}

var (
	errPoolAccountStale = errors.New("account left the pool or was reconnected")
	errPoolIneligible   = errors.New("account can no longer add files to this pool folder")
)
