package handlers

import (
	"bytes"
	"context"
	"crypto/md5"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"maps"
	"slices"
	"strings"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

// sharedFake adds content, uploads and trash to the fake Drive.
type sharedFake struct {
	*poolDrive
	next     int
	data     map[string][]byte
	sessions map[string]*sharedSession
	// fault answers a call itself. With after set, the work is done first.
	fault func(step, user string) (err error, after bool)
}
type sharedSession struct {
	spec connectors.PoolUploadSpec
	user string
	data []byte
}
type sharedFakeSource struct {
	poolDriveSource
	f *sharedFake
}

func (s sharedFakeSource) do(step string, fn func(user string) error) error {
	s.d.mu.Lock()
	defer s.d.mu.Unlock()
	u := s.d.users[s.id]
	if u.err != nil {
		return u.err
	}
	var fault error
	if s.f.fault != nil {
		var after bool
		if fault, after = s.f.fault(step, u.id); fault != nil && !after {
			return fault
		}
	}
	if err := fn(u.id); err != nil {
		return err
	}
	return fault
}

func (s sharedFakeSource) item(id string) (connectors.PoolMediaItem, error) {
	f, _, err := s.get(id)
	return connectors.PoolMediaItem{PoolFile: f, CanTrash: f.OwnedByMe}, err
}

func (s sharedFakeSource) add(id, parent, name, user string, folder bool, data []byte) {
	access := maps.Clone(s.d.files[parent].access)
	access[s.d.files[parent].owner] = "writer"
	s.d.files[id] = &poolDriveFile{parent: parent, name: name, owner: user, folder: folder, size: int64(len(data)), access: access}
	s.f.data[id] = data
}

func (s sharedFakeSource) PoolFind(_ context.Context, folder, name string) (out []connectors.PoolFile, err error) {
	err = s.do("find", func(string) error {
		if _, _, err := s.get(folder); err != nil {
			return err
		}
		for id, f := range s.d.files {
			if c, _, err := s.get(id); err == nil && f.parent == folder && f.name == name {
				out = append(out, c)
			}
		}
		return nil
	})
	return out, err
}

func (s sharedFakeSource) PoolMediaStat(_ context.Context, id string) (i connectors.PoolMediaItem, err error) {
	err = s.do("stat", func(string) (err error) { i, err = s.item(id); return err })
	return i, err
}

func (s sharedFakeSource) PoolMediaDownload(_ context.Context, id, span string) (d connectors.PoolMediaDownload, err error) {
	err = s.do("download", func(string) (err error) {
		d.File, err = s.item(id)
		data := s.f.data[id]
		if span != "" {
			start, end, ok := connectors.MediaRange(span, int64(len(data)))
			if !ok {
				return connectors.ErrRangeNotSatisfiable
			}
			data = data[start : end+1]
		}
		d.Body = io.NopCloser(bytes.NewReader(data))
		return err
	})
	return d, err
}

func (s sharedFakeSource) PoolMediaExport(context.Context, string, string) (io.ReadCloser, connectors.PoolMediaItem, error) {
	panic("unused")
}
func (s sharedFakeSource) PoolMediaThumbnail(context.Context, string) (io.ReadCloser, int64, error) {
	panic("unused")
}
func (s sharedFakeSource) PoolMediaRename(context.Context, string, string, string) (connectors.PoolFile, error) {
	panic("unused")
}
func (s sharedFakeSource) PoolMediaMove(context.Context, string, string, string) (connectors.PoolFile, error) {
	panic("unused")
}
func (s sharedFakeSource) PoolMediaNameTaken(context.Context, string, string) (bool, error) {
	panic("unused")
}

func (s sharedFakeSource) PoolMediaCreateFolder(_ context.Context, parent, name string) (out connectors.PoolFile, err error) {
	err = s.do("mkdir", func(user string) error {
		s.f.next++
		id := fmt.Sprintf("dir-%d", s.f.next)
		s.add(id, parent, name, user, true, nil)
		out, _, _ = s.get(id)
		return nil
	})
	return out, err
}

func (s sharedFakeSource) PoolMediaTrash(_ context.Context, parent, id string) error {
	return s.do("trash", func(user string) error {
		i, err := s.item(id)
		if err != nil {
			return err
		}
		if i.ParentID != parent {
			return connectors.ErrMissing
		}
		if !i.CanTrash {
			return connectors.ErrDenied
		}
		delete(s.d.files, id)
		return nil
	})
}

func (s sharedFakeSource) PoolUploadNameTaken(context.Context, string, string) (bool, error) {
	panic("unused")
}

func (s sharedFakeSource) PoolUploadID(context.Context) (id string, err error) {
	err = s.do("id", func(string) error { s.f.next++; id = fmt.Sprintf("file-%d", s.f.next); return nil })
	return id, err
}

func (s sharedFakeSource) PoolUploadStart(_ context.Context, spec connectors.PoolUploadSpec) (id string, err error) {
	err = s.do("start", func(user string) error {
		id = "session-" + spec.FileID
		s.f.sessions[id] = &sharedSession{spec: spec, user: user}
		return nil
	})
	return id, err
}

func (s sharedFakeSource) PoolUploadStatus(ctx context.Context, session string, total int64) (connectors.PoolUploadProgress, error) {
	return s.send("status", session, nil)
}

func (s sharedFakeSource) PoolUploadSend(_ context.Context, session string, offset, total int64, chunk []byte) (connectors.PoolUploadProgress, error) {
	step := "send"
	if offset+int64(len(chunk)) == total {
		step = "last"
	}
	return s.send(step, session, chunk)
}

func (s sharedFakeSource) send(step, session string, chunk []byte) (p connectors.PoolUploadProgress, err error) {
	err = s.do(step, func(user string) error {
		u := s.f.sessions[session]
		if u == nil || u.user != user {
			return connectors.ErrPoolSessionGone
		}
		u.data = append(u.data, chunk...)
		p.Offset = int64(len(u.data))
		if p.Done = p.Offset == u.spec.Size && (step != "status" || s.d.files[u.spec.FileID] != nil); p.Done && s.d.files[u.spec.FileID] == nil {
			s.add(u.spec.FileID, u.spec.FolderID, u.spec.Name, user, false, u.data)
		}
		return nil
	})
	return p, err
}

func (s sharedFakeSource) PoolUploadStop(_ context.Context, session string) error {
	return s.do("stop", func(string) error { delete(s.f.sessions, session); return nil })
}

func (s sharedFakeSource) PoolUploadFile(_ context.Context, id string) (out connectors.PoolUploadedFile, err error) {
	err = s.do("file", func(string) error {
		f, _, err := s.get(id)
		if err != nil {
			return err
		}
		sum := md5.Sum(s.f.data[id])
		out = connectors.PoolUploadedFile{ID: id, Name: f.Name, Parent: f.ParentID, MD5: hex.EncodeToString(sum[:]), OwnerID: f.Owner.PermissionID, Size: *f.Size}
		return nil
	})
	return out, err
}

type sharedFixture struct {
	*poolFixture
	fake *sharedFake
	pool uuid.UUID
	*sharedPool
}

func setupShared(t *testing.T) *sharedFixture {
	f := &sharedFixture{poolFixture: setupPools(t)}
	f.fake = &sharedFake{poolDrive: f.drive, data: map[string][]byte{"a": []byte("hello"), "b": []byte("world!")}, sessions: map[string]*sharedSession{}}
	const gib = 1 << 30
	f.drive.users[f.owner].q, f.drive.users[f.editor].q = known(15*gib, 9*gib), known(15*gib, 8*gib)
	f.h.source = func(_ context.Context, a accountWithProvider) (connectors.GooglePoolSource, error) {
		return sharedFakeSource{poolDriveSource{f.drive, a.ID}, f.fake}, nil
	}
	f.pool = f.create(f.editor).ID
	f.sharedPool = f.connect(f.uid)
	f.staging = t.TempDir()
	return f
}

func (f *sharedFixture) connect(user uuid.UUID) *sharedPool {
	f.t.Helper()
	p, err := newSharedPool(WithStorageActor(f.t.Context(), user), f.h, f.poolFixture.ws, f.pool)
	if err != nil {
		f.t.Fatal(err)
	}
	return p
}

func (f *sharedFixture) put(key, body string) connectors.Object {
	f.t.Helper()
	o, err := f.PutObject(f.t.Context(), key, strings.NewReader(body), int64(len(body)), "text/plain")
	if err != nil {
		f.t.Fatal(key, err)
	}
	return o
}

func (f *sharedFixture) want(key, body string) connectors.Object {
	f.t.Helper()
	r, o, err := f.GetObject(f.t.Context(), key)
	if err != nil {
		f.t.Fatal(key, err)
	}
	defer r.Close()
	got, _ := io.ReadAll(r)
	if string(got) != body || o.Size != int64(len(body)) {
		f.t.Fatalf("%s: got %q size %d, want %q", key, got, o.Size, body)
	}
	return o
}

func (f *sharedFixture) fails(err, want error) {
	f.t.Helper()
	if !errors.Is(err, want) {
		f.t.Fatalf("got %v, want %v", err, want)
	}
}

// named counts the live Drive files with this name.
func (f *sharedFixture) named(name string) (n int) {
	f.drive.mu.Lock()
	defer f.drive.mu.Unlock()
	for _, d := range f.drive.files {
		if d.name == name {
			n++
		}
	}
	return n
}

func (f *sharedFixture) list(prefix, delimiter string, limit int) string {
	f.t.Helper()
	var out []string
	for token := ""; ; {
		page, err := f.ListObjects(f.t.Context(), prefix, delimiter, token, limit)
		if err != nil {
			f.t.Fatal(err)
		}
		if n := len(page.Objects) + len(page.CommonPrefixes); n > limit {
			f.t.Fatalf("page of %d entries", n)
		}
		keys := slices.Clone(page.CommonPrefixes)
		for _, o := range page.Objects {
			keys = append(keys, o.Key)
		}
		slices.Sort(keys)
		if out = append(out, keys...); !page.IsTruncated {
			return strings.Join(out, " ")
		}
		token = page.NextContinuationToken
	}
}
