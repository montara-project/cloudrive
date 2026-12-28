package connectors

import (
	"context"
	"crypto/md5"
	"errors"
	"io"
	"strings"
	"time"
)

// refusePoolFile keeps a virtual pool's own bytes from leaving without the pool.
func (n *MoverNode) refusePoolFile() {
	if IsVirtualBlob(n.Name) || IsVirtualBlob(n.Ref.Key) {
		n.Unsupported = "pool_file"
	}
}

// MoverPool is a storage pool as a copy destination. PutObject may replace a
// key, so a pool must also offer a create that never does. CreateObject returns
// ErrCollision for a key that holds anything else, and the stored object when
// the same token already wrote it.
type MoverPool interface {
	Connector
	CreateObject(ctx context.Context, key string, r io.Reader, size int64, contentType, token string) (Object, error)
}

// moverPool addresses objects by key. Its folders exist only through files.
type moverPool struct{ p MoverPool }

func moverPoolObject(key string, o Object) moverStat {
	etag := strings.Trim(o.ETag, `"`)
	n := moverStat{etag: etag, MoverNode: MoverNode{Ref: MoverRef{Key: key}, Name: baseName(key), Size: o.Size, ModifiedAt: o.LastModified, MoveBlocked: "move_unsupported"}}
	if etag != "" || o.ID != "" { // without either, a replaced copy would look unchanged
		// A shared Drive file can be edited in place and keep its ID.
		n.Version = moverVersion(key, o.ID, etag, itoa(o.Size), o.LastModified.UTC().Format(time.RFC3339Nano))
	}
	if etag != "" {
		n.Checksum = "etag:" + etag
	}
	if !moverName(n.Name) {
		n.Unsupported = "bad_name"
	}
	return n
}

func moverPoolFolder(key string) moverStat {
	n := moverPrefix(key)
	n.MoveBlocked = "move_unsupported"
	return n
}

// populated also finds an empty folder where the pool has real ones.
func (m moverPool) populated(ctx context.Context, key string) (bool, error) {
	if _, err := m.p.StatObject(ctx, key+"/"); err == nil || !errors.Is(err, ErrMissing) && !errors.Is(err, ErrInvalidPath) {
		return err == nil, err
	}
	page, err := m.p.ListObjects(ctx, key+"/", "/", "", 1)
	if errors.Is(err, ErrMissing) {
		return false, nil
	}
	return len(page.Objects)+len(page.CommonPrefixes) > 0, err
}

func (m moverPool) stat(ctx context.Context, ref MoverRef) (moverStat, error) {
	if ref.ID != "" || ref.Key != "" && !moverKey(ref.Key) {
		return moverStat{}, ErrInvalidPath
	}
	if ref.Key == "" {
		_, err := m.p.ListObjects(ctx, "", "/", "", 1)
		return moverPoolFolder(""), err
	}
	o, err := m.p.StatObject(ctx, ref.Key)
	if err == nil {
		return moverPoolObject(ref.Key, o), nil
	}
	if errors.Is(err, ErrMissing) {
		if ok, e := m.populated(ctx, ref.Key); e != nil {
			return moverStat{}, e
		} else if ok {
			return moverPoolFolder(ref.Key), nil
		}
	}
	return moverStat{}, err
}

func (m moverPool) list(ctx context.Context, ref MoverRef, cursor string) (MoverPage, error) {
	if ref.ID != "" || ref.Key != "" && !moverKey(ref.Key) {
		return MoverPage{}, ErrInvalidPath
	}
	prefix := ref.Key
	if prefix != "" {
		prefix += "/"
	}
	page, err := m.p.ListObjects(ctx, prefix, "/", cursor, 200)
	if err != nil {
		return MoverPage{}, err
	}
	if page.IsTruncated && (page.NextContinuationToken == "" || page.NextContinuationToken == cursor) {
		return MoverPage{}, errMoverUnavailable
	}
	var out MoverPage
	if page.IsTruncated {
		out.Next = page.NextContinuationToken
	}
	add := func(n moverStat, raw string) {
		if !strings.HasPrefix(raw, prefix) || !moverName(strings.TrimPrefix(raw, prefix)) {
			n.Unsupported = "bad_name"
		}
		out.Items = append(out.Items, n.MoverNode)
	}
	for _, p := range page.CommonPrefixes {
		p = strings.TrimSuffix(p, "/")
		add(moverPoolFolder(p), p)
	}
	for _, o := range page.Objects {
		if o.Key != prefix {
			add(moverPoolObject(o.Key, o), o.Key)
		}
	}
	return out, nil
}

func (m moverPool) open(ctx context.Context, n moverStat, offset int64) (moverBody, error) {
	if offset > 0 {
		return nil, ErrNotSupported
	}
	body, _, err := m.p.GetObject(ctx, n.Ref.Key)
	return body, err
}

// child checks that the name is free. The parent may be a folder without files
// yet, which a pool cannot show.
func (m moverPool) child(ctx context.Context, ref MoverRef, name string) (string, error) {
	if ref.ID != "" || ref.Key != "" && !moverKey(ref.Key) {
		return "", ErrInvalidPath
	}
	key := name
	if ref.Key != "" {
		if _, err := m.p.StatObject(ctx, ref.Key); err == nil {
			return "", ErrMissing // a file took the folder's name
		} else if !errors.Is(err, ErrMissing) {
			return "", err
		}
		key = ref.Key + "/" + name
	}
	if len(key) > 1023 {
		return "", ErrTransferLimit
	}
	return key, nil
}

// folder reserves nothing: files below it are still created one by one and
// never replace anything.
func (m moverPool) folder(ctx context.Context, ref MoverRef, name, _ string) (MoverNode, error) {
	key, err := m.child(ctx, ref, name)
	if err != nil {
		return MoverNode{}, err
	}
	if _, err = m.stat(ctx, MoverRef{Key: key}); err == nil {
		return MoverNode{}, ErrCollision
	} else if !errors.Is(err, ErrMissing) {
		return MoverNode{}, err
	}
	return moverPoolFolder(key).MoverNode, nil
}

// moverSource feeds a pool and rechecks permission for every chunk.
type moverSource struct {
	s    *moverStream
	next int64 // where the permission is due again
	err  error // what the pool may have wrapped
}

func (r *moverSource) Read(p []byte) (int, error) {
	if r.err != nil {
		return 0, r.err
	}
	n := int(min(int64(len(p)), r.s.n.Size-r.s.pos, 256<<10))
	if n == 0 {
		if len(p) == 0 {
			return 0, nil
		}
		return 0, io.EOF
	}
	if r.s.pos >= r.next {
		r.next = r.s.pos + moverChunk
		if r.err = r.s.f.Authorize(r.s.ctx); r.err != nil {
			return 0, r.err
		}
	}
	if r.err = r.s.read(p[:n]); r.err != nil {
		return 0, r.err
	}
	return n, nil
}

// Seek lets a pool offer the file to its next account after a clear refusal.
func (r *moverSource) Seek(offset int64, whence int) (int64, error) {
	switch {
	case whence == io.SeekCurrent && offset == 0:
	case whence == io.SeekStart && r.err == nil:
		if r.err = r.s.seek(offset); r.err != nil {
			return 0, r.err
		}
		r.next = 0
	default:
		return 0, ErrNotSupported
	}
	return r.s.pos, nil
}

func (m moverPool) write(ctx context.Context, f *MoverFile, n moverStat, s *moverStream) (MoverNode, error) {
	fail := func(err error) (MoverNode, error) { return MoverNode{}, err }
	key, err := m.child(ctx, f.Parent, f.Name)
	if err != nil {
		return fail(err)
	}
	if ok, err := m.populated(ctx, key); err != nil {
		return fail(err)
	} else if ok {
		return fail(ErrCollision)
	}
	cp, err := f.checkpoint()
	if err != nil {
		return fail(err)
	}
	if err = s.seek(0); err != nil {
		return fail(err)
	}
	if err = f.Authorize(ctx); err != nil {
		return fail(err)
	}
	from := &moverSource{s: s}
	made, err := m.p.CreateObject(ctx, key, from, n.Size, n.put.ContentType, f.Key)
	if from.err != nil {
		return fail(from.err)
	}
	if err != nil {
		return fail(err)
	}
	if made.Size != n.Size {
		return fail(ErrTransferChanged)
	}
	if err = s.seek(n.Size); err != nil { // an earlier attempt had stored it already
		return fail(err)
	}
	s.mark(&cp)
	if err = f.save(ctx, cp, n.Size); err != nil {
		return fail(err)
	}
	// A pool's ETag is no MD5 for every provider, so always read it back.
	done, err := m.stat(ctx, MoverRef{Key: key})
	if err != nil {
		return fail(err)
	}
	if done.Folder || done.Size != n.Size || done.Version == "" {
		return fail(ErrTransferChanged)
	}
	back := &moverStream{ctx: ctx, f: f, src: m, n: done, hash: md5.New()}
	err = back.seek(done.Size)
	back.close()
	if err != nil {
		return fail(err)
	}
	now, err := m.stat(ctx, MoverRef{Key: key})
	if err != nil {
		return fail(err)
	}
	if back.sum() != cp.Sum || now.Version != done.Version {
		return fail(ErrTransferChanged)
	}
	return now.MoverNode, nil
}

// abandon has nothing to close: the pool settles its own unfinished writes.
func (moverPool) abandon(context.Context, *MoverFile, moverCheckpoint) error { return nil }

// A pool is only a destination.
func (moverPool) trash(context.Context, *MoverFile, moverStat) error { return ErrNotSupported }
func (moverPool) trashFolder(context.Context, *MoverFile, moverStat) error {
	return ErrNotSupported
}
func (moverPool) hidden(context.Context, *MoverFile, moverProof) (bool, error) {
	return false, ErrNotSupported
}
func (moverPool) restore(context.Context, *MoverFile, moverProof) error { return ErrNotSupported }
