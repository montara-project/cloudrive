package handlers

import (
	"context"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

// moverEngine adapts the provider engine to the Transfer Center queue. The
// queue authorizes the person; the engine only sees scoped connectors.
type moverEngine struct{ app *app.Application }

func newMoverEngine(a *app.Application) transferEngine { return moverEngine{a} }

func moverOut(n transferNode) connectors.MoverNode {
	return connectors.MoverNode{
		Ref: connectors.MoverRef(n.Ref), Name: n.Name, Folder: n.Folder, Size: n.Size, Version: n.Version, Checksum: n.Checksum,
		ModifiedAt: n.ModifiedAt, Unsupported: n.Unsupported, MoveBlocked: n.MoveBlocked, Shared: n.Shared, Audience: n.Audience,
	}
}

func moverIn(n connectors.MoverNode) transferNode {
	return transferNode{
		Ref: transferRef(n.Ref), Name: n.Name, Folder: n.Folder, Size: n.Size, Version: n.Version, Checksum: n.Checksum,
		ModifiedAt: n.ModifiedAt, Unsupported: n.Unsupported, MoveBlocked: n.MoveBlocked, Shared: n.Shared, Audience: n.Audience,
	}
}

func moverFile(f transferFile) connectors.MoverFile {
	return connectors.MoverFile{
		Key: f.Key.String(), Source: f.Source.Conn, Dest: f.Dest.Conn, Node: moverOut(f.Node), Parent: connectors.MoverRef(f.Parent),
		Name: f.Name, Move: f.Move, Force: f.Force, Checkpoint: f.Checkpoint, Authorize: f.Authorize, Save: f.Save, Proof: f.Proof, SaveProof: f.SaveProof, Throttle: f.Throttle,
	}
}

// linked marks files whose active Cloudrive public link would stop working.
func (e moverEngine) linked(ctx context.Context, account uuid.UUID, nodes []connectors.MoverNode) error {
	files := map[string]int{}
	for i, n := range nodes {
		if n.Ref.ID != "" && !n.Folder {
			files[n.Ref.ID] = i
		}
	}
	if len(files) == 0 {
		return nil
	}
	rows, err := e.app.DB.QueryContext(ctx, `SELECT DISTINCT file_id FROM public_links WHERE account_id=$1 AND revoked_at IS NULL AND expires_at>now()`, account)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			return err
		}
		if i, ok := files[id]; ok {
			nodes[i].MoveBlocked = "linked"
		}
	}
	return rows.Err()
}

func (e moverEngine) unlinked(ctx context.Context, f transferFile) error {
	nodes := []connectors.MoverNode{moverOut(f.Node)}
	nodes[0].MoveBlocked = ""
	err := e.linked(ctx, f.Source.Account.ID, nodes)
	if err == nil && nodes[0].MoveBlocked != "" {
		err = connectors.ErrMoverShared
	}
	return err
}

func (e moverEngine) Stat(ctx context.Context, ep transferEndpoint, ref transferRef) (transferNode, error) {
	n, err := connectors.MoverStat(ctx, ep.Conn, connectors.MoverRef(ref))
	if err != nil {
		return transferNode{}, err
	}
	nodes := []connectors.MoverNode{n}
	err = e.linked(ctx, ep.Account.ID, nodes)
	return moverIn(nodes[0]), err
}

func (e moverEngine) List(ctx context.Context, ep transferEndpoint, folder transferRef, cursor string) (transferPage, error) {
	page, err := connectors.MoverList(ctx, ep.Conn, connectors.MoverRef(folder), cursor)
	if err != nil {
		return transferPage{}, err
	}
	if err = e.linked(ctx, ep.Account.ID, page.Items); err != nil {
		return transferPage{}, err
	}
	out := transferPage{Next: page.Next, Items: make([]transferNode, len(page.Items))}
	for i, n := range page.Items {
		out.Items[i] = moverIn(n)
	}
	return out, nil
}

func (moverEngine) EnsureFolder(ctx context.Context, ep transferEndpoint, parent transferRef, name string, key uuid.UUID) (transferNode, error) {
	n, err := connectors.MoverFolder(ctx, ep.Conn, connectors.MoverRef(parent), name, key.String())
	return moverIn(n), err
}

func (e moverEngine) CopyFile(ctx context.Context, f transferFile) (transferNode, error) {
	if f.Move {
		if err := e.unlinked(ctx, f); err != nil {
			return transferNode{}, err
		}
	}
	n, err := connectors.MoverCopy(ctx, moverFile(f))
	return moverIn(n), err
}

func (e moverEngine) TrashSource(ctx context.Context, f transferFile, copied transferNode) error {
	if err := e.unlinked(ctx, f); err != nil {
		return err
	}
	// Checked again with the last authorization, just before the trash request.
	file := moverFile(f)
	file.Authorize = func(ctx context.Context) error {
		if err := f.Authorize(ctx); err != nil {
			return err
		}
		return e.unlinked(ctx, f)
	}
	return connectors.MoverTrash(ctx, file, moverOut(copied))
}

func (moverEngine) TrashFolder(ctx context.Context, f transferFile) error {
	return connectors.MoverTrashFolder(ctx, moverFile(f))
}

func (moverEngine) RestoreSource(ctx context.Context, f transferFile) error {
	return connectors.MoverRestore(ctx, moverFile(f))
}

func (moverEngine) Compare(a, b transferNode) string {
	return connectors.MoverCompare(moverOut(a), moverOut(b))
}

func (e moverEngine) CheckMove(ctx context.Context, f transferFile) error {
	if err := e.unlinked(ctx, f); err != nil {
		return err
	}
	return connectors.MoverCheckMove(ctx, moverFile(f))
}

func (moverEngine) Abandon(ctx context.Context, f transferFile) error {
	return connectors.MoverAbandon(ctx, moverFile(f))
}
