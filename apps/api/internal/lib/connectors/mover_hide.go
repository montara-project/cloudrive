package connectors

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/minio/minio-go/v7"
)

const moverVersions = 1000 // newer versions of one key that are inspected

// above lists what is newer than version, newest first. found is false when
// that version no longer exists.
func (m moverS3) above(ctx context.Context, full, version string) (newer []minio.ObjectInfo, found bool, err error) {
	list, stop := context.WithCancel(ctx)
	defer stop()
	for v := range m.s.client.ListObjectsIter(list, m.s.bucket, minio.ListObjectsOptions{Prefix: full, Recursive: true, WithVersions: true}) {
		if v.Err != nil {
			return nil, false, moverS3Error(ctx, v.Err)
		}
		if v.Key != full {
			break // versions of one key are adjacent
		}
		if v.VersionID == version && !v.IsDeleteMarker {
			return newer, true, nil
		}
		if len(newer) == moverVersions {
			return nil, false, ErrTransferLimit
		}
		newer = append(newer, v)
	}
	return newer, false, ctx.Err()
}

func (m moverS3) removeMarker(ctx context.Context, full, marker string) error {
	return moverS3Error(ctx, m.core().RemoveObject(ctx, m.s.bucket, full, minio.RemoveObjectOptions{VersionID: marker}))
}

func moverFullKey(m moverS3, n MoverNode) string {
	if n.Folder {
		return m.s.fullKey(n.Ref.Key + "/")
	}
	return m.s.fullKey(n.Ref.Key)
}

// hidden reads what an earlier or just finished hide did. A marker is ours
// only when the provider told us its ID; its position proves nothing.
func (m moverS3) hidden(ctx context.Context, f *MoverFile, p moverProof) (bool, error) {
	if p.None {
		return true, nil
	}
	full := moverFullKey(m, f.Node)
	newer, found, err := m.above(ctx, full, p.Version)
	switch {
	case err != nil:
		return false, err
	case !found:
		return false, ErrMoverUnconfirmed
	case len(newer) == 0:
		return false, nil // the source is current
	}
	for i, v := range newer {
		if !v.IsDeleteMarker || p.Marker == "" || v.VersionID != p.Marker {
			continue
		}
		if i == len(newer)-1 {
			return true, nil
		}
		if newer[i+1].IsDeleteMarker {
			return false, ErrMoverUnconfirmed
		}
		// Another writer raced us. Take back our own marker, nothing else.
		if err = m.removeMarker(ctx, full, p.Marker); errors.Is(err, ErrDenied) {
			return false, ErrMoverUnconfirmed
		} else if err != nil {
			return false, err // the saved marker lets a retry finish this
		}
		_ = f.SaveProof(ctx, nil) // a stale proof is harmless
		return false, ErrTransferChanged
	}
	switch {
	case !newer[0].IsDeleteMarker:
		return false, ErrTransferChanged // a newer file is visible
	case len(newer) == 1:
		return true, nil // exactly the planned version is hidden, by whomever
	}
	return false, ErrMoverUnconfirmed
}

// hide puts a delete marker over exactly the planned version. The proof is
// stored first, so a lost answer can be judged after a restart.
func (m moverS3) hide(ctx context.Context, f *MoverFile, n moverStat) error {
	if reason, err := m.blocked(ctx); err != nil {
		return err
	} else if reason != "" {
		return ErrNotSupported
	}
	key := n.Ref.Key
	if n.Folder {
		key += "/"
	}
	now, version, err := m.head(ctx, key)
	if err != nil {
		return err
	}
	if version == "" && m.s.b2Drive == nil {
		version = "null" // stored before versioning was turned on
	}
	if version == "" || version == "null" && m.s.b2Drive != nil || strings.ContainsAny(n.etag, "\r\n\"*") ||
		now.etag == "" || now.etag != n.etag || n.Folder && now.Size != 0 || !n.Folder && now.Version != n.Version {
		return ErrTransferChanged
	}
	full, p := m.s.fullKey(key), moverProof{Version: version}
	current := func() error {
		newer, found, err := m.above(ctx, full, version)
		if err == nil && (!found || len(newer) > 0) {
			err = ErrTransferChanged
		}
		return err
	}
	if err = current(); err != nil {
		return err
	}
	if err = f.saveProof(ctx, p); err != nil {
		return err
	}
	if err = f.Authorize(ctx); err != nil {
		return err
	}
	if err = current(); err != nil {
		return err
	}
	// From here a cancellation must not stop us from learning the outcome.
	finish, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	defer cancel()
	var sent error
	if m.s.b2Drive != nil {
		p.Marker, sent = m.hideB2(finish, full)
	} else {
		p.Marker, sent = m.hideAmazon(finish, full, n.etag)
	}
	settle, stop := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	defer stop()
	var saved error
	if p.Marker != "" {
		saved = f.saveProof(settle, p)
	}
	gone, err := m.hidden(settle, f, p)
	switch {
	case err != nil:
		return err
	case gone:
		return saved
	case sent != nil:
		return sent
	}
	return errMoverUnavailable
}

// restore removes only our own marker. It never writes an object, so it cannot
// replace anything: a newer file stays current.
func (m moverS3) restore(ctx context.Context, f *MoverFile, p moverProof) error {
	if p.None {
		return nil
	}
	if !moverKey(f.Node.Ref.Key) || p.Version == "" {
		return ErrMoverUnconfirmed
	}
	full := moverFullKey(m, f.Node)
	state := func() (own bool, err error) {
		newer, found, err := m.above(ctx, full, p.Version)
		switch {
		case err != nil:
			return false, err
		case !found:
			return false, ErrMissing
		case len(newer) == 0:
			return false, nil
		case !newer[0].IsDeleteMarker:
			return false, ErrCollision
		case p.Marker == "":
			return false, ErrMoverUnconfirmed
		case newer[0].VersionID != p.Marker:
			return false, ErrTransferChanged
		}
		return true, nil
	}
	own, err := state()
	if err != nil || !own {
		return err
	}
	// A file and a folder may not end up sharing one name.
	if f.Node.Folder {
		if _, _, err = m.head(ctx, f.Node.Ref.Key); err == nil {
			return ErrCollision
		} else if !errors.Is(err, ErrMissing) {
			return err
		}
	} else if used, err := m.populated(ctx, f.Node.Ref.Key); err != nil {
		return err
	} else if used {
		return ErrCollision
	}
	if err = f.Authorize(ctx); err != nil {
		return err
	}
	if own, err = state(); err != nil || !own {
		return err
	}
	sent := m.removeMarker(ctx, full, p.Marker)
	if own, err = state(); err != nil || !own { // also settles a lost answer
		return err
	}
	if sent != nil {
		return sent
	}
	return errMoverUnavailable
}
