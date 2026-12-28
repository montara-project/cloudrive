package connectors

import (
	"context"
	"net/url"
)

func (m moverGoogle) setTrashed(ctx context.Context, id string, trashed bool) error {
	client, err := m.client(ctx)
	if err != nil {
		return err
	}
	action := "restore"
	if trashed {
		action = "trash"
	}
	err = m.g.patchDrive(ctx, client, id, action, url.Values{}, map[string]any{"trashed": trashed})
	m.g.mu.Lock()
	clear(m.g.paths)
	m.g.mu.Unlock()
	return err
}

func (m moverGoogle) trash(ctx context.Context, f *MoverFile, n moverStat) error {
	m.g.edit.Lock()
	defer m.g.edit.Unlock()
	if err := f.saveProof(ctx, moverProof{Version: n.Version}); err != nil {
		return err
	}
	if err := f.Authorize(ctx); err != nil {
		return err
	}
	return m.setTrashed(ctx, n.Ref.ID, true)
}

// hidden relies on Google showing the same item, by ID, in Trash.
func (m moverGoogle) hidden(ctx context.Context, f *MoverFile, p moverProof) (bool, error) {
	n, err := m.stat(ctx, f.Node.Ref)
	if err != nil {
		return false, moverGone(n, err, f.Node)
	}
	return n.trashed && n.Version == p.Version, nil
}

// restore takes the item out of Trash by ID. Google allows equal names, so a
// newer item with this name is reported instead of being doubled.
func (m moverGoogle) restore(ctx context.Context, f *MoverFile, p moverProof) error {
	m.g.edit.Lock()
	defer m.g.edit.Unlock()
	n, err := m.stat(ctx, f.Node.Ref)
	if err != nil {
		return err // also when its folder is still in Trash
	}
	if n.Version != p.Version || n.parent == "" {
		return ErrTransferChanged
	}
	if !n.trashed {
		return nil
	}
	now, err := m.get(ctx, n.Ref.ID)
	if err != nil {
		return err
	}
	if !now.OwnedByMe || !now.Capabilities.CanUntrash {
		return ErrDenied
	}
	files, next, err := m.query(ctx, driveNameQuery(n.Name, n.parent), "", "100")
	if err != nil {
		return err
	}
	for _, other := range files {
		if other.ID != n.Ref.ID && other.Name == n.Name {
			return ErrCollision
		}
	}
	if next != "" {
		return ErrCollision
	}
	if err = f.Authorize(ctx); err != nil {
		return err
	}
	sent := m.setTrashed(ctx, n.Ref.ID, false)
	if n, err = m.stat(ctx, f.Node.Ref); err != nil { // settles a lost answer
		return err
	}
	switch {
	case n.Version != p.Version:
		return ErrTransferChanged
	case !n.trashed:
		return nil
	case sent != nil:
		return sent
	}
	return errMoverUnavailable
}
