package connectors

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
)

// ErrMoverCopyChanged means a retry found the source hidden and the copy changed or missing.
var ErrMoverCopyChanged = errors.New("destination changed after the source was hidden")

// ErrMoverUnconfirmed: the provider never said whether the source was hidden,
// and its versions do not prove it. A person has to look; nothing was removed.
var ErrMoverUnconfirmed = fmt.Errorf("the provider did not confirm the trash step: %w", ErrTransferChanged)

// moverProof is stored before a source is hidden and completed afterwards.
type moverProof struct {
	Version string // the exact source: an S3 version ID or MoverNode.Version
	Marker  string `json:",omitempty"` // our own delete marker, as answered by the provider
	None    bool   `json:",omitempty"` // an S3 folder without an object of its own
}

func (f *MoverFile) proof() (p moverProof, ok bool, err error) {
	if len(f.Proof) == 0 {
		return p, false, nil
	}
	if json.Unmarshal(f.Proof, &p) != nil || p.Version == "" && !p.None {
		return p, false, ErrMoverUnconfirmed
	}
	return p, true, nil
}

func (f *MoverFile) saveProof(ctx context.Context, p moverProof) error {
	raw, err := json.Marshal(p)
	if err == nil {
		err = f.SaveProof(ctx, raw)
	}
	if err == nil {
		f.Proof = raw
	}
	return err
}

// earlier reports whether a previous attempt already hid the source.
func (f *MoverFile) earlier(ctx context.Context, src moverEnd) (bool, error) {
	p, ok, err := f.proof()
	if err != nil || !ok {
		return false, err
	}
	return src.hidden(ctx, f, p)
}

// moverGone reads a source that cannot be found. Without a proof somebody else
// may have removed it, so that is never a finished move.
func moverGone(n moverStat, err error, planned MoverNode) error {
	if errors.Is(err, ErrMissing) || err == nil && n.trashed && n.Version == planned.Version {
		return ErrMoverUnconfirmed
	}
	return err
}

// MoverTrashFolder trashes an unchanged, unshared folder with nothing in it.
func MoverTrashFolder(ctx context.Context, f MoverFile) error {
	end, err := moverFor(f.Source)
	if err != nil {
		return err
	}
	folder := f.Node
	if folder.Ref == (MoverRef{}) || !folder.Folder {
		return ErrInvalidPath
	}
	if gone, err := f.earlier(ctx, end); gone || err != nil {
		return err
	}
	n, err := end.stat(ctx, folder.Ref)
	if n.refusePoolFile(); n.Unsupported == "pool_file" || IsVirtualBlob(folder.Ref.Key) {
		return ErrVirtualBlob
	}
	if errors.Is(err, ErrMissing) && folder.Ref.ID == "" {
		return f.saveProof(ctx, moverProof{None: true}) // it only existed through its files
	}
	if err = moverGone(n, err, folder); err != nil {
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
	return end.trashFolder(ctx, &f, n)
}

// MoverRestore puts a moved source back where it was. It replaces nothing and
// never touches the copy. Repeating it after a lost answer is safe.
func MoverRestore(ctx context.Context, f MoverFile) error {
	src, err := moverFor(f.Source)
	if err != nil {
		return err
	}
	if f.Node.Ref == (MoverRef{}) {
		return ErrInvalidPath
	}
	p, ok, err := f.proof()
	if err != nil {
		return err
	}
	if !ok {
		return ErrMoverUnconfirmed
	}
	return src.restore(ctx, &f, p)
}
