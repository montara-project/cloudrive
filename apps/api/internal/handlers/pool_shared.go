package handlers

import (
	"context"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"github.com/google/uuid"
)

type storageActorKey struct{}

// WithStorageActor names the user whose rights a shared pool call checks.
func WithStorageActor(ctx context.Context, user uuid.UUID) context.Context {
	return context.WithValue(ctx, storageActorKey{}, user)
}

// sharedPool serves a Google shared folder pool by path. Every call checks
// the acting user's role and the members against Google again.
//
// shortcut: that is a few Google calls per member and object. Cache the member
// check for some seconds if S3 clients with many small files get too slow.
type sharedPool struct {
	media          *poolMediaHandler
	uploads        *poolUploads
	ws, user, pool uuid.UUID
	staging        string
}

// SharedPoolConnector opens a pool of workspace ws for the actor in ctx.
func SharedPoolConnector(ctx context.Context, a *app.Application, ws, poolID uuid.UUID) (connectors.Connector, error) {
	p, err := newSharedPool(ctx, &poolHandler{app: a}, ws, poolID)
	if err != nil {
		return nil, err
	}
	if reg := ConnectorRegistry(a); reg != nil {
		p.staging = reg.StagingDir
	}
	return p, nil
}

// GatewayPool opens the pool behind a bucket for the S3 gateway.
func GatewayPool(a *app.Application) func(context.Context, *models.S3Bucket, uuid.UUID) (connectors.Connector, error) {
	return func(ctx context.Context, b *models.S3Bucket, user uuid.UUID) (connectors.Connector, error) {
		ctx = WithStorageActor(ctx, user)
		if b.VirtualPoolID.Valid {
			return VirtualConnector(ctx, a, b.WorkspaceID, b.VirtualPoolID.UUID)
		}
		return SharedPoolConnector(ctx, a, b.WorkspaceID, b.SharedPoolID.UUID)
	}
}

func newSharedPool(ctx context.Context, pools *poolHandler, ws, poolID uuid.UUID) (*sharedPool, error) {
	user, _ := ctx.Value(storageActorKey{}).(uuid.UUID)
	if user == uuid.Nil {
		return nil, errors.New("shared pool access needs an acting user")
	}
	tx, err := pools.app.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if err := poolGuard(ctx, tx, ws, user); err != nil {
		return nil, err
	}
	if _, err := loadPool(ctx, tx, ws, poolID); err != nil {
		return nil, err
	}
	return &sharedPool{media: &poolMediaHandler{pools: pools}, ws: ws, user: user, pool: poolID,
		uploads: &poolUploads{db: pools.app.DB, box: pools.app.Repositories.StorageAccount.Box, gate: poolGate{pools}}}, nil
}

type sharedSource struct {
	connectors.PoolMediaSource
	find   connectors.PoolFindSource
	list   connectors.GooglePoolSource
	canAdd bool
}

// sharedMembers are the members that can use the pool now. unclear means that
// others could not be checked, so what nobody sees may still exist.
type sharedMembers struct {
	list    []sharedSource
	unclear bool
}

// open returns the pool folder ID and its members.
func (p *sharedPool) open(ctx context.Context) (string, sharedMembers, error) {
	var out sharedMembers
	pool, checks, err := p.media.pools.verify(ctx, p.ws, p.user, p.pool)
	if err != nil {
		return "", out, err
	}
	out.unclear = slices.ContainsFunc(pool.Members, poolMemberUnclear)
	for _, c := range p.media.orderedChecks(pool, checks) {
		media, err := p.media.openMedia(c.check)
		find, ok := c.check.source.(connectors.PoolFindSource)
		if err != nil || !ok {
			return "", out, connectors.ErrNotSupported
		}
		out.list = append(out.list, sharedSource{media, find, c.check.source, c.check.folder.CanAddChildren})
	}
	if len(out.list) == 0 {
		return "", out, connectors.ErrPoolUnavailable
	}
	return pool.FolderID, out, nil
}

// union asks every member and merges the answers by file ID, because a member
// may not see everything. If any member gave no answer, the files found come
// with ErrPoolUnavailable or that member's error: they may not be all.
func (p *sharedPool) union(srcs sharedMembers, ask func(sharedSource) ([]connectors.PoolFile, error)) ([]connectors.PoolFile, error) {
	found, errs := make([][]connectors.PoolFile, len(srcs.list)), make([]error, len(srcs.list))
	poolEach(len(srcs.list), func(i int) { found[i], errs[i] = ask(srcs.list[i]) })
	var out []connectors.PoolFile
	var failure error
	if srcs.unclear {
		failure = connectors.ErrPoolUnavailable
	}
	answered, denied := false, false
	seen := map[string]bool{}
	for i, err := range errs {
		switch {
		case err == nil:
			answered = true
		case errors.Is(err, connectors.ErrDenied):
			denied = true
		case !errors.Is(err, connectors.ErrMissing):
			failure = err
		}
		for _, f := range found[i] {
			if !seen[f.ID] {
				seen[f.ID] = true
				out = append(out, f)
			}
		}
	}
	switch {
	case failure != nil || answered:
		return out, failure
	case denied:
		return nil, connectors.ErrDenied
	}
	return nil, connectors.ErrMissing
}

// sharedVersions splits files of one name into what a reader sees and what
// writes by key left behind: replaced files and files never confirmed.
type sharedVersions struct {
	seen, stale []connectors.PoolFile
	pending     bool // an upload may still be writing one of them
}

// versions groups the files of one folder by name.
func (p *sharedPool) versions(ctx context.Context, files []connectors.PoolFile) (map[string]*sharedVersions, error) {
	out := map[string]*sharedVersions{}
	names, ids := map[string]string{}, make([]string, 0, len(files))
	for _, f := range files {
		names[f.ID], ids = f.Name, append(ids, f.ID)
		if out[f.Name] == nil {
			out[f.Name] = &sharedVersions{}
		}
	}
	rows, err := p.uploads.db.QueryContext(ctx, `SELECT file_id,'',state FROM storage_pool_uploads WHERE replaces IS NOT NULL AND state<>'completed' AND file_id=ANY($1::text[])
 UNION ALL SELECT file_id,unnest(replaces),state FROM storage_pool_uploads WHERE replaces IS NOT NULL AND state='completed' AND file_id=ANY($1::text[])`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	hidden := map[string]bool{}
	for rows.Next() {
		var id, old, state string
		if err := rows.Scan(&id, &old, &state); err != nil {
			return nil, err
		}
		switch {
		case old == "":
			hidden[id] = true
			out[names[id]].pending = out[names[id]].pending || state == "uploading"
		case names[old] == names[id]:
			hidden[old] = true
		}
	}
	for _, f := range files {
		if v := out[f.Name]; hidden[f.ID] {
			v.stale = append(v.stale, f)
		} else {
			v.seen = append(v.seen, f)
		}
	}
	return out, rows.Err()
}

func (p *sharedPool) lookup(ctx context.Context, srcs sharedMembers, folder, name string, wantFolder bool) (sharedVersions, error) {
	files, err := p.union(srcs, func(s sharedSource) ([]connectors.PoolFile, error) { return s.find.PoolFind(ctx, folder, name) })
	files = slices.DeleteFunc(files, func(f connectors.PoolFile) bool { return f.Folder != wantFolder || f.Name != name })
	if len(files) == 0 { // a file that one member sees is proof, its absence needs all
		return sharedVersions{}, err
	}
	all, err := p.versions(ctx, files)
	if err != nil {
		return sharedVersions{}, err
	}
	return *all[name], nil
}

// one returns the only visible version. Files that others gave the same name
// make a key ambiguous.
func (v sharedVersions) one() (connectors.PoolFile, error) {
	switch len(v.seen) {
	case 0:
		return connectors.PoolFile{}, connectors.ErrMissing
	case 1:
		return v.seen[0], nil
	}
	return connectors.PoolFile{}, connectors.ErrAmbiguousPath
}

// sharedKey splits a key into folders and a name. The name of "a/b/" is empty.
func sharedKey(key string) ([]string, string, error) {
	parts := strings.Split(key, "/")
	last := len(parts) - 1
	for i, s := range parts {
		if s == "." || s == ".." || s == "" && (i < last || last == 0) || strings.ContainsRune(s, 0) {
			return nil, "", connectors.ErrInvalidPath
		}
	}
	if len(key) > 1024 || last > 45 { // folder checks stop at 50 levels
		return nil, "", connectors.ErrInvalidPath
	}
	return parts[:last], parts[last], nil
}

// folder walks from the pool folder down, so the result is inside the pool.
func (p *sharedPool) folder(ctx context.Context, root string, srcs sharedMembers, dirs []string) (string, error) {
	for _, name := range dirs {
		v, err := p.lookup(ctx, srcs, root, name, true)
		if err != nil {
			return "", err
		}
		f, err := v.one()
		if err != nil {
			return "", err
		}
		root = f.ID
	}
	return root, nil
}

func sharedObject(key string, f connectors.PoolFile) connectors.Object {
	o := connectors.Object{ID: f.ID, Key: key, ETag: f.ID, ContentType: f.MimeType, LastModified: f.ModifiedAt}
	if f.Size != nil {
		o.Size = *f.Size
	}
	return o
}

func (p *sharedPool) stat(ctx context.Context, key string) (srcs sharedMembers, _ connectors.PoolFile, _ error) {
	dirs, name, err := sharedKey(key)
	if err != nil {
		return srcs, connectors.PoolFile{}, err
	}
	root, srcs, err := p.open(ctx)
	if err != nil {
		return srcs, connectors.PoolFile{}, err
	}
	folder, err := p.folder(ctx, root, srcs, dirs)
	if err != nil {
		return srcs, connectors.PoolFile{}, err
	}
	if name == "" { // the marker of an existing folder
		return srcs, connectors.PoolFile{ID: folder, Folder: true}, nil
	}
	v, err := p.lookup(ctx, srcs, folder, name, false)
	if err != nil {
		return srcs, connectors.PoolFile{}, err
	}
	f, err := v.one()
	return srcs, f, err
}

func (p *sharedPool) StatObject(ctx context.Context, key string) (connectors.Object, error) {
	_, f, err := p.stat(ctx, key)
	if err != nil {
		return connectors.Object{}, err
	}
	return sharedObject(key, f), nil
}

func (p *sharedPool) GetObject(ctx context.Context, key string) (io.ReadCloser, connectors.Object, error) {
	return p.download(ctx, key, "")
}

func (p *sharedPool) GetObjectRange(ctx context.Context, key string, start, end, _ int64) (io.ReadCloser, connectors.Object, error) {
	return p.download(ctx, key, fmt.Sprintf("bytes=%d-%d", start, end))
}

func (p *sharedPool) download(ctx context.Context, key, byteRange string) (io.ReadCloser, connectors.Object, error) {
	srcs, f, err := p.stat(ctx, key)
	if err != nil {
		return nil, connectors.Object{}, err
	}
	if f.Folder {
		return io.NopCloser(strings.NewReader("")), sharedObject(key, f), nil
	}
	err = connectors.ErrDenied
	for _, s := range srcs.list {
		d, e := s.PoolMediaDownload(ctx, f.ID, byteRange)
		if e != nil {
			if !errors.Is(e, connectors.ErrMissing) { // others can still see it
				err = e
			}
			continue
		}
		if d.File.ParentID != f.ParentID {
			d.Body.Close()
			return nil, connectors.Object{}, connectors.ErrMissing
		}
		return d.Body, sharedObject(key, d.File.PoolFile), nil
	}
	return nil, connectors.Object{}, err
}

// discard moves one file to the Drive trash through any member that may.
func (p *sharedPool) discard(ctx context.Context, srcs sharedMembers, folder, id string) error {
	err := connectors.ErrMissing
	for _, s := range srcs.list {
		e := s.PoolMediaTrash(ctx, folder, id)
		if e == nil {
			return nil
		}
		if s := poolErrorStatus(e); s != "denied" && s != "missing" {
			return e // unclear: the caller has to look again
		}
		if !errors.Is(e, connectors.ErrMissing) {
			err = connectors.ErrDenied
		}
	}
	if errors.Is(err, connectors.ErrMissing) {
		return nil
	}
	return err
}

// DeleteObject uses the Drive trash. Leftovers of earlier versions go first,
// so that deleting the current one never brings an old one back.
func (p *sharedPool) DeleteObject(ctx context.Context, key string) error {
	dirs, name, err := sharedKey(key)
	if err != nil {
		return err
	}
	if name == "" { // folders disappear only in Drive, S3 markers hold no data
		return nil
	}
	root, srcs, err := p.open(ctx)
	if err != nil {
		return err
	}
	folder, err := p.folder(ctx, root, srcs, dirs)
	if err != nil {
		return err
	}
	if err := p.settleName(ctx, folder, name); err != nil {
		return err
	}
	v, err := p.lookup(ctx, srcs, folder, name, false)
	if err != nil {
		return err
	}
	if v.pending {
		return errSharedBusy
	}
	f, err := v.one()
	if err != nil {
		return err
	}
	for _, old := range append(v.stale, f) {
		if err := p.discard(ctx, srcs, folder, old.ID); err != nil {
			return err
		}
	}
	p.expire(ctx, folder)
	return nil
}

// expire makes the pool's file page list this folder again.
func (p *sharedPool) expire(ctx context.Context, folder string) {
	p.media.syncCache(context.WithoutCancel(ctx), p.ws, p.user, p.pool, []string{folder}, nil)
}
