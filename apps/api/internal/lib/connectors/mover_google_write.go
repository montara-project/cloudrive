package connectors

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"
)

// writable requires a live folder below the root that accepts new files.
func (m moverGoogle) writable(ctx context.Context, ref MoverRef) (string, error) {
	n, err := m.stat(ctx, ref)
	if err != nil {
		return "", err
	}
	if !n.Folder || n.trashed {
		return "", ErrMissing
	}
	f, err := m.get(ctx, n.Ref.ID)
	if err != nil {
		return "", err
	}
	if !f.Capabilities.CanAddChildren || !f.Capabilities.CanListChildren {
		return "", ErrDenied
	}
	return f.ID, nil
}

// taken finds this transfer's own item, or reports a foreign one. Google
// allows equal names, so every match counts.
func (m moverGoogle) taken(ctx context.Context, parent, name, key string) (own *moverGoogleFile, err error) {
	files, next, err := m.query(ctx, driveNameQuery(name, parent), "", "100")
	if err != nil {
		return nil, err
	}
	foreign := next != ""
	for i := range files {
		if files[i].AppProperties[moverTagName] == key {
			own = &files[i]
		} else if files[i].Name == name {
			foreign = true
		}
	}
	if own == nil && foreign {
		return nil, ErrCollision
	}
	return own, nil
}

func (m moverGoogle) folder(ctx context.Context, ref MoverRef, name, key string) (MoverNode, error) {
	parent, err := m.writable(ctx, ref)
	if err != nil {
		return MoverNode{}, err
	}
	m.g.edit.Lock()
	defer m.g.edit.Unlock()
	own, err := m.taken(ctx, parent, name, key)
	if err != nil {
		return MoverNode{}, err
	}
	id := ""
	if own != nil {
		if own.MimeType != folderMime {
			return MoverNode{}, ErrCollision
		}
		id = own.ID
	} else {
		if id, err = m.g.PoolUploadID(ctx); err != nil {
			return MoverNode{}, err
		}
		resp, err := m.post(ctx, driveAPI+"/files?fields=id", map[string]any{
			"id": id, "name": name, "mimeType": folderMime, "parents": []string{parent}, "appProperties": map[string]string{moverTagName: key},
		}, nil)
		if err == nil {
			resp.Body.Close()
		} else if !errors.Is(err, ErrPoolUploadUnclear) && !errors.Is(err, ErrCollision) {
			return MoverNode{}, err
		} // the ID is ours, so reading it settles an unclear answer
	}
	n, err := m.stat(ctx, MoverRef{ID: id})
	if errors.Is(err, ErrMissing) {
		err = errMoverUnavailable
	}
	if err == nil && (!n.Folder || n.trashed || n.parent != parent || n.Name != name) {
		err = ErrTransferChanged
	}
	return n.MoverNode, err
}

// start opens a session for the reserved ID. It cannot replace a file.
func (m moverGoogle) start(ctx context.Context, f *MoverFile, n moverStat, id, parent string) (string, error) {
	meta := map[string]any{"id": id, "name": f.Name, "parents": []string{parent}, "appProperties": map[string]string{moverTagName: f.Key}}
	if !n.ModifiedAt.IsZero() {
		meta["modifiedTime"] = n.ModifiedAt.UTC().Format(time.RFC3339Nano)
	}
	mime := n.put.ContentType
	if mime == "" {
		mime = "application/octet-stream"
	}
	resp, err := m.post(ctx, "https://www.googleapis.com"+googleUploadPath+"?uploadType=resumable&fields=id", meta, http.Header{
		"X-Upload-Content-Type":   {mime},
		"X-Upload-Content-Length": {strconv.FormatInt(n.Size, 10)},
	})
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	session := resp.Header.Get("Location")
	if !validPoolSession(session) {
		return "", ErrPoolUploadUnclear
	}
	return session, nil
}

func (m moverGoogle) write(ctx context.Context, f *MoverFile, n moverStat, s *moverStream) (MoverNode, error) {
	fail := func(err error) (MoverNode, error) { return MoverNode{}, err }
	parent, err := m.writable(ctx, f.Parent)
	if err != nil {
		return fail(err)
	}
	cp, err := f.checkpoint()
	if err != nil {
		return fail(err)
	}
	if cp.ID == "" {
		own, err := m.taken(ctx, parent, f.Name, f.Key)
		if err != nil {
			return fail(err)
		}
		if own != nil {
			cp.ID = own.ID
		} else if cp.ID, err = m.g.PoolUploadID(ctx); err != nil {
			return fail(err)
		}
		if err = f.save(ctx, cp, 0); err != nil {
			return fail(err)
		}
	}
	// Ask for the reserved ID first: a lost final answer means it exists.
	var offset int64
	done := false
	if _, err = m.get(ctx, cp.ID); err == nil {
		done = true
	} else if !errors.Is(err, ErrMissing) {
		return fail(err)
	}
	if !done && cp.Session != "" {
		p, err := m.g.PoolUploadStatus(ctx, cp.Session, n.Size)
		switch {
		case errors.Is(err, ErrPoolSessionGone):
			cp.Session = ""
		case err != nil:
			return fail(err)
		default:
			offset, done = p.Offset, p.Done
		}
	}
	if !done && cp.Session == "" {
		if _, err = m.taken(ctx, parent, f.Name, f.Key); err != nil {
			return fail(err)
		}
		if err = f.Authorize(ctx); err != nil {
			return fail(err)
		}
		cp.Session, err = m.start(ctx, f, n, cp.ID, parent)
		if err != nil {
			return fail(err)
		}
		if err = f.save(ctx, cp, 0); err != nil {
			return fail(err)
		}
	}
	buf := make([]byte, min(n.Size, moverChunk))
	for !done {
		if err = s.seek(offset); err != nil {
			return fail(err)
		}
		chunk := buf[:min(n.Size-offset, moverChunk)]
		if err = s.read(chunk); err != nil {
			return fail(err)
		}
		for !done && (len(chunk) > 0 || n.Size == 0) {
			if err = f.Authorize(ctx); err != nil {
				return fail(err)
			}
			call, cancel := context.WithTimeout(ctx, 10*time.Minute)
			p, err := m.g.PoolUploadSend(call, cp.Session, offset, n.Size, chunk)
			cancel()
			if ctx.Err() != nil {
				return fail(ctx.Err())
			}
			if err != nil {
				return fail(err)
			}
			took := p.Offset - offset
			if !p.Done && (took <= 0 || took > int64(len(chunk))) {
				return fail(errMoverUnavailable) // the next attempt asks for the status
			}
			offset, done = p.Offset, p.Done
			if !done {
				chunk = chunk[took:]
			}
		}
		s.mark(&cp)
		if err = f.save(ctx, cp, offset); err != nil {
			return fail(err)
		}
	}
	if err = s.seek(n.Size); err != nil { // rebuild the MD5 after a lost answer
		return fail(err)
	}
	s.mark(&cp)
	if err = f.save(ctx, cp, n.Size); err != nil {
		return fail(err)
	}
	got, err := m.get(ctx, cp.ID)
	if errors.Is(err, ErrMissing) {
		err = errMoverUnavailable
	}
	if err != nil {
		return fail(err)
	}
	d, err := m.stat(ctx, MoverRef{ID: cp.ID})
	if err != nil {
		return fail(err)
	}
	if !d.trashed && got.MD5Checksum == "" {
		return fail(errMoverUnavailable) // Google has not finished the checksum
	}
	if d.trashed || d.parent != parent || d.Name != f.Name || got.Size != n.Size || got.MD5Checksum != cp.Sum || got.AppProperties[moverTagName] != f.Key {
		return fail(ErrTransferChanged)
	}
	return d.MoverNode, nil
}

func (m moverGoogle) abandon(ctx context.Context, _ *MoverFile, cp moverCheckpoint) error {
	if cp.Session == "" {
		return nil
	}
	return m.g.PoolUploadStop(ctx, cp.Session)
}
