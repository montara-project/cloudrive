package connectors

import (
	"context"
	"crypto/md5"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/minio/minio-go/v7"
)

var (
	// ErrMoverShared: trashing the source would take access away from someone.
	ErrMoverShared = fmt.Errorf("source is shared: %w", ErrDenied)
	// errMoverUnavailable hides provider text, which can quote signed URLs.
	errMoverUnavailable = errors.New("storage provider did not answer clearly")
)

// MoverRef names one item. Google uses ID and S3 uses Key. Empty is the root.
type MoverRef struct{ ID, Key string }

type MoverNode struct {
	Ref                      MoverRef
	Name                     string
	Folder                   bool
	Size                     int64
	Version, Checksum        string
	ModifiedAt               time.Time
	Unsupported, MoveBlocked string
	Shared                   bool
}

type MoverPage struct {
	Items []MoverNode
	Next  string
}

// MoverFile is one file copy. Key is stable across retries and tags the copy,
// so a replay recognizes its own result instead of creating another one.
type MoverFile struct {
	Key          string
	Source, Dest Connector
	Node         MoverNode
	Parent       MoverRef
	Name         string
	Move         bool
	Checkpoint   []byte
	Authorize    func(context.Context) error
	Save         func(context.Context, []byte, int64) error
	Throttle     func(context.Context, int) error
}

type moverCheckpoint struct {
	ID, Session, UploadID string
	Offset                int64  // bytes covered by Hash
	Hash                  []byte // resumable MD5 state
	Sum                   string // MD5 of the whole streamed source
}

func (f *MoverFile) checkpoint() (cp moverCheckpoint, err error) {
	if len(f.Checkpoint) > 0 && json.Unmarshal(f.Checkpoint, &cp) != nil {
		err = ErrTransferChanged
	}
	return cp, err
}

func (f *MoverFile) save(ctx context.Context, cp moverCheckpoint, done int64) error {
	raw, err := json.Marshal(cp)
	if err == nil {
		err = f.Save(ctx, raw, done)
	}
	if err == nil {
		f.Checkpoint = raw
	}
	return err
}

type moverStat struct {
	MoverNode
	parent, etag, md5 string
	versionID         string
	trashed           bool
	put               minio.PutObjectOptions // metadata an S3 copy keeps
}

type moverEnd interface {
	stat(context.Context, MoverRef) (moverStat, error)
	list(context.Context, MoverRef, string) (MoverPage, error)
	open(context.Context, moverStat, int64) (moverBody, error)
	folder(context.Context, MoverRef, string, string) (MoverNode, error)
	write(context.Context, *MoverFile, moverStat, *moverStream) (MoverNode, error)
	abandon(context.Context, *MoverFile, moverCheckpoint) error
	trash(context.Context, moverStat) error
	trashFolder(context.Context, moverStat) error
}

func moverFor(c Connector) (moverEnd, error) {
	switch v := c.(type) {
	case *gdriveConnector:
		return moverGoogle{v}, nil
	case *s3Connector:
		return moverS3{v}, nil
	}
	return nil, ErrNotSupported
}

func moverName(s string) bool { return utf8.ValidString(s) && file701Name(s) }

func moverVersion(parts ...string) string {
	raw, _ := json.Marshal(parts)
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:16])
}

func MoverStat(ctx context.Context, c Connector, ref MoverRef) (MoverNode, error) {
	end, err := moverFor(c)
	if err != nil {
		return MoverNode{}, err
	}
	n, err := end.stat(ctx, ref)
	return n.MoverNode, err
}

func MoverList(ctx context.Context, c Connector, folder MoverRef, cursor string) (MoverPage, error) {
	end, err := moverFor(c)
	if err != nil {
		return MoverPage{}, err
	}
	return end.list(ctx, folder, cursor)
}

// MoverFolder creates a folder, or returns the one it created earlier for key.
func MoverFolder(ctx context.Context, c Connector, parent MoverRef, name, key string) (MoverNode, error) {
	end, err := moverFor(c)
	if err != nil {
		return MoverNode{}, err
	}
	if !moverName(name) || key == "" {
		return MoverNode{}, ErrInvalidPath
	}
	return end.folder(ctx, parent, name, key)
}

// MoverCompare never reports "same" without equal checksums. An S3 ETag is not
// always an MD5, so unequal values only prove a difference between MD5s.
func MoverCompare(a, b MoverNode) string {
	if a.Folder != b.Folder || !a.Folder && a.Size >= 0 && b.Size >= 0 && a.Size != b.Size {
		return "different"
	}
	kindA, sumA, _ := strings.Cut(a.Checksum, ":")
	kindB, sumB, _ := strings.Cut(b.Checksum, ":")
	switch {
	case a.Folder || sumA == "" || sumB == "":
		return "unknown"
	case sumA == sumB:
		return "same"
	case kindA == "md5" && kindB == "md5":
		return "different"
	}
	return "unknown"
}

func (f *MoverFile) ends() (src, dst moverEnd, err error) {
	if f.Key == "" || !moverName(f.Name) || f.Node.Folder {
		return nil, nil, ErrInvalidPath
	}
	if src, err = moverFor(f.Source); err == nil {
		dst, err = moverFor(f.Dest)
	}
	return src, dst, err
}

// current requires the exact source that was planned.
func (f *MoverFile) current(ctx context.Context, src moverEnd) (moverStat, error) {
	n, err := src.stat(ctx, f.Node.Ref)
	if err != nil {
		return n, err
	}
	switch n.Unsupported {
	case "":
	case "native_file", "shortcut":
		return n, ErrTransferNative
	case "bad_name":
		return n, ErrInvalidPath
	default:
		return n, ErrDenied
	}
	if n.Folder || n.trashed || n.Version != f.Node.Version {
		return n, ErrTransferChanged
	}
	return n, nil
}

// movable decides on live metadata. to is the destination folder before the
// copy exists, and the copy itself before the source is trashed.
func (f *MoverFile) movable(ctx context.Context, n moverStat, to string) error {
	switch n.MoveBlocked {
	case "":
		return nil
	case "shared":
		src, a := f.Source.(*gdriveConnector)
		dst, b := f.Dest.(*gdriveConnector)
		if !a || !b {
			return ErrMoverShared
		}
		return moverShares(ctx, src, n.Ref.ID, dst, to)
	case "move_unsupported":
		return ErrNotSupported
	}
	return ErrDenied
}

func (f *MoverFile) parentID(ctx context.Context, dst moverEnd) (string, error) {
	p, err := dst.stat(ctx, f.Parent)
	return p.Ref.ID, err
}

// MoverCheckMove reports whether f may later leave its source.
func MoverCheckMove(ctx context.Context, f MoverFile) error {
	src, dst, err := f.ends()
	if err != nil {
		return err
	}
	n, err := f.current(ctx, src)
	if err != nil {
		return err
	}
	parent, err := f.parentID(ctx, dst)
	if err != nil {
		return err
	}
	return f.movable(ctx, n, parent)
}

// MoverCopy returns only after the stored bytes match the bytes read from an
// unchanged source. It creates one new object and never replaces anything.
func MoverCopy(ctx context.Context, f MoverFile) (MoverNode, error) {
	src, dst, err := f.ends()
	if err != nil {
		return MoverNode{}, err
	}
	n, err := f.current(ctx, src)
	if err != nil {
		return MoverNode{}, err
	}
	if f.Move {
		parent, err := f.parentID(ctx, dst)
		if err != nil {
			return MoverNode{}, err
		}
		if err = f.movable(ctx, n, parent); err != nil {
			return MoverNode{}, err
		}
	}
	cp, err := f.checkpoint()
	if err != nil {
		return MoverNode{}, err
	}
	s := &moverStream{ctx: ctx, f: &f, src: src, n: n, hash: md5.New()}
	s.restore(cp)
	defer s.close()
	copied, err := dst.write(ctx, &f, n, s)
	if err != nil {
		return MoverNode{}, err
	}
	if n.md5 != "" && n.md5 != s.sum() {
		return MoverNode{}, ErrTransferChanged
	}
	if _, err = f.current(ctx, src); err != nil {
		return MoverNode{}, err
	}
	return copied, nil
}

// moverGone accepts a source that already left. Google must show the same item
// in Trash: "missing" there can also mean it was moved outside the root.
func moverGone(n moverStat, err error, planned MoverNode) bool {
	if errors.Is(err, ErrMissing) {
		return planned.Ref.ID == ""
	}
	return err == nil && n.trashed && n.Version == planned.Version
}

// MoverTrash removes the source reversibly, after proving that the copy is
// still the verified one and the source is still what was copied.
func MoverTrash(ctx context.Context, f MoverFile, copied MoverNode) error {
	src, dst, err := f.ends()
	if err != nil {
		return err
	}
	cp, err := f.checkpoint()
	if err != nil {
		return err
	}
	verify := func() error {
		d, err := dst.stat(ctx, copied.Ref)
		if errors.Is(err, ErrMissing) {
			return ErrTransferChanged
		}
		if err == nil && (d.Folder || d.trashed || copied.Version == "" || d.Version != copied.Version) {
			err = ErrTransferChanged
		}
		return err
	}
	if err = verify(); err != nil {
		return err
	}
	n, err := src.stat(ctx, f.Node.Ref)
	if moverGone(n, err, f.Node) {
		return nil // an earlier attempt finished, and the copy is intact
	}
	if err != nil {
		return err
	}
	if n, err = f.current(ctx, src); err != nil {
		return err
	}
	if cp.Sum == "" || n.Ref.ID != "" && n.Ref.ID == copied.Ref.ID || moverTag(n.put.UserMetadata) == f.Key {
		return ErrTransferChanged // no proof, or source and copy are one object
	}
	if n.md5 == "" && n.etag != cp.Sum { // no provider MD5: read the source again
		s := &moverStream{ctx: ctx, f: &f, src: src, n: n, hash: md5.New()}
		err = s.seek(n.Size)
		s.close()
		if err != nil {
			return err
		}
		if s.sum() != cp.Sum {
			return ErrTransferChanged
		}
		if n, err = f.current(ctx, src); err != nil {
			return err
		}
		if err = verify(); err != nil {
			return err
		}
	} else if n.md5 != "" && n.md5 != cp.Sum {
		return ErrTransferChanged
	}
	if err = f.movable(ctx, n, copied.Ref.ID); err != nil {
		return err
	}
	if err = f.Authorize(ctx); err != nil {
		return err
	}
	return src.trash(ctx, n)
}

// MoverTrashFolder trashes an unchanged, unshared folder with nothing in it.
func MoverTrashFolder(ctx context.Context, c Connector, folder MoverNode) error {
	end, err := moverFor(c)
	if err != nil {
		return err
	}
	if folder.Ref == (MoverRef{}) || !folder.Folder {
		return ErrInvalidPath
	}
	n, err := end.stat(ctx, folder.Ref)
	if moverGone(n, err, folder) {
		return nil
	}
	if err != nil {
		return err
	}
	if !n.Folder || n.trashed || n.Version != folder.Version || n.parent == "" && n.Ref.ID != "" {
		return ErrTransferChanged
	}
	switch n.MoveBlocked {
	case "":
	case "shared":
		return ErrMoverShared
	case "move_unsupported":
		return ErrNotSupported
	default:
		return ErrDenied
	}
	return end.trashFolder(ctx, n)
}

// MoverAbandon closes an unfinished upload. A finished file always stays.
func MoverAbandon(ctx context.Context, f MoverFile) error {
	_, dst, err := f.ends()
	if err != nil {
		return err
	}
	cp, err := f.checkpoint()
	if err != nil {
		return err
	}
	return dst.abandon(ctx, &f, cp)
}
