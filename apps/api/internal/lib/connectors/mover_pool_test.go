package connectors

import (
	"bytes"
	"context"
	"crypto/md5"
	"encoding/hex"
	"errors"
	"io"
	"slices"
	"strings"
	"testing"
)

type fakePoolObject struct {
	Object
	data  []byte
	token string
}

// fakePool keeps the promises of MoverPool. PutObject is missing on purpose:
// calling it would panic.
type fakePool struct {
	Connector
	files map[string]*fakePoolObject
	reads int
	lose  bool // the next create stores the file but its answer is lost
	spoil bool // the next create stores other bytes
	again bool // the first account refuses after it read some bytes
}

func newFakePool() *fakePool { return &fakePool{files: map[string]*fakePoolObject{}} }

func (p *fakePool) set(key, data, token string) Object {
	sum := md5.Sum([]byte(data))
	o := &fakePoolObject{Object: Object{ID: token, Key: key, Size: int64(len(data)), ETag: hex.EncodeToString(sum[:])}, data: []byte(data), token: token}
	p.files[key] = o
	return o.Object
}

func (p *fakePool) CreateObject(_ context.Context, key string, r io.Reader, size int64, _, token string) (Object, error) {
	if o := p.files[key]; o != nil {
		if o.token == token {
			return o.Object, nil
		}
		return Object{}, ErrCollision
	}
	p.reads++
	if p.again {
		p.again = false
		if _, err := io.CopyN(io.Discard, r, size/2); err != nil {
			return Object{}, err
		}
		if _, err := r.(io.Seeker).Seek(0, io.SeekStart); err != nil {
			return Object{}, err
		}
	}
	data, err := io.ReadAll(r)
	if err != nil || int64(len(data)) != size {
		return Object{}, errors.New("short read")
	}
	if p.spoil && size > 0 {
		p.spoil, data[0] = false, data[0]+1
	}
	o := p.set(key, string(data), token)
	if p.lose {
		p.lose = false
		return Object{}, errors.New("connection reset")
	}
	return o, nil
}

func (p *fakePool) StatObject(_ context.Context, key string) (Object, error) {
	if o := p.files[key]; o != nil {
		return o.Object, nil
	}
	return Object{}, ErrMissing
}

func (p *fakePool) GetObject(_ context.Context, key string) (io.ReadCloser, Object, error) {
	o := p.files[key]
	if o == nil {
		return nil, Object{}, ErrMissing
	}
	return io.NopCloser(bytes.NewReader(o.data)), o.Object, nil
}

func (p *fakePool) ListObjects(_ context.Context, prefix, delimiter, _ string, _ int) (page ListPage, _ error) {
	for key, o := range p.files {
		rest, ok := strings.CutPrefix(key, prefix)
		if dir, _, deep := strings.Cut(rest, "/"); ok && deep && delimiter != "" {
			if dir = prefix + dir + "/"; !slices.Contains(page.CommonPrefixes, dir) {
				page.CommonPrefixes = append(page.CommonPrefixes, dir)
			}
		} else if ok {
			page.Objects = append(page.Objects, o.Object)
		}
	}
	return page, nil
}

// poolSources gives one source of each provider. Pairs are reused so that
// every kind of trash is covered.
func poolSources(t *testing.T, data []byte) (out []moverPair) {
	for _, p := range moverPairs(t, data) {
		if strings.HasSuffix(p.name, "-s3") {
			p.name = strings.TrimSuffix(p.name, "-s3")
			out = append(out, p)
		}
	}
	return out
}

func poolRun(t *testing.T, p moverPair, pool *fakePool) *moverRun {
	return newMoverRun(t, p.ctx, p.src, pool, p.from, MoverRef{Key: "new/folder"}, "out.bin")
}

func TestMoverIntoPool(t *testing.T) {
	for _, size := range []int{0, 5, 17<<20 + 3} {
		data := moverBytes(size)
		for _, p := range poolSources(t, data) {
			for _, lose := range []bool{false, true} {
				t.Run(p.name+"-"+itoa(int64(size)), func(t *testing.T) {
					if p.gone() {
						t.Skip("moved by the previous case")
					}
					pool := newFakePool()
					pool.lose, pool.again = lose, lose
					r := poolRun(t, p, pool)
					copied, err := MoverCopy(p.ctx, r.MoverFile)
					if lose {
						if err == nil || p.gone() {
							t.Fatal("a lost answer passed as success")
						}
						r.Checkpoint = nil
						copied, err = MoverCopy(p.ctx, r.MoverFile)
					}
					if err != nil || pool.reads != 1 || !bytes.Equal(pool.files["new/folder/out.bin"].data, data) {
						t.Fatal("copy", err, pool.reads)
					}
					if lose {
						return
					}
					for range 2 {
						if err = MoverTrash(p.ctx, r.MoverFile, copied); err != nil || !p.gone() {
							t.Fatal("trash", err)
						}
					}
					if err = MoverRestore(p.ctx, r.MoverFile); err != nil || p.gone() {
						t.Fatal("undo", err)
					}
				})
			}
		}
	}
}

func TestMoverPoolKeepsSource(t *testing.T) {
	data := moverBytes(100)
	for name, c := range map[string]struct {
		before func(*fakePool)
		after  func(*fakePool)
		stop   bool
		want   error
	}{
		"taken":      {before: func(p *fakePool) { p.set("new/folder/out.bin", "theirs", "other") }, want: ErrCollision},
		"folder":     {before: func(p *fakePool) { p.set("new/folder/out.bin/x", "theirs", "other") }, want: ErrCollision},
		"parent":     {before: func(p *fakePool) { p.set("new/folder", "theirs", "other") }, want: ErrMissing},
		"wrong data": {before: func(p *fakePool) { p.spoil = true }, want: ErrTransferChanged},
		"stopped":    {stop: true, want: errMoverStop},
		"replaced":   {after: func(p *fakePool) { p.set("new/folder/out.bin", "newer", "other") }, want: ErrTransferChanged},
		"deleted":    {after: func(p *fakePool) { delete(p.files, "new/folder/out.bin") }, want: ErrTransferChanged},
	} {
		for _, p := range poolSources(t, data) {
			t.Run(name+"-"+p.name, func(t *testing.T) {
				pool := newFakePool()
				if c.before != nil {
					c.before(pool)
				}
				r := poolRun(t, p, pool)
				if c.stop {
					calls := 0
					r.Authorize = func(context.Context) error {
						if calls++; calls > 1 {
							return errMoverStop
						}
						return nil
					}
				}
				copied, err := MoverCopy(p.ctx, r.MoverFile)
				if c.after != nil {
					if err != nil {
						t.Fatal(err)
					}
					c.after(pool)
					err = MoverTrash(p.ctx, r.MoverFile, copied)
				}
				if !errors.Is(err, c.want) || p.gone() {
					t.Fatal(err, p.gone())
				}
				if o := pool.files["new/folder/out.bin"]; name == "taken" && string(o.data) != "theirs" {
					t.Fatal("overwritten")
				}
			})
		}
	}
}

func TestMoverPoolFolders(t *testing.T) {
	pool := newFakePool()
	pool.set("docs/a.txt", "a", "1")
	pool.set("top.txt", "b", "2")
	page, err := MoverList(t.Context(), pool, MoverRef{}, "")
	if err != nil || len(page.Items) != 2 || page.Items[0].Ref.Key != "docs" || !page.Items[0].Folder || page.Items[1].Name != "top.txt" {
		t.Fatal(page, err)
	}
	for name, want := range map[string]error{"docs": ErrCollision, "top.txt": ErrCollision, "fresh": nil} {
		if n, err := MoverFolder(t.Context(), pool, MoverRef{}, name, "k"); !errors.Is(err, want) || want == nil && n.Ref.Key != name {
			t.Fatal(name, n, err)
		}
	}
	if n, err := MoverStat(t.Context(), pool, MoverRef{Key: "docs"}); err != nil || !n.Folder {
		t.Fatal(n, err)
	}
	if err = MoverTrashFolder(t.Context(), *folderFile(pool, page.Items[0])); !errors.Is(err, ErrNotSupported) {
		t.Fatal(err)
	}
}

// The rule holds in the plan, before the copy and before the trash step.
func TestMoverRefusesPoolFiles(t *testing.T) {
	const blob = "cloudrive-0191c2a4-7b1e-7c3a-9f00-0123456789ab"
	s3, c := newFakeS3(t, false)
	s3.put("root/"+blob, []byte("bytes"), nil)
	s3.put("root/plain.txt", []byte("bytes"), nil)
	drive, ctx, g := newFakeDrive(t, "srcroot")
	drive.add("blob", "srcroot", blob, "application/x-test", "bytes")
	for name, src := range map[string]struct {
		ctx  context.Context
		conn Connector
		ref  MoverRef
	}{"s3": {t.Context(), c, MoverRef{Key: blob}}, "google": {ctx, g, MoverRef{ID: "blob"}}} {
		t.Run(name, func(t *testing.T) {
			page, err := MoverList(src.ctx, src.conn, MoverRef{}, "")
			if err != nil || !slices.ContainsFunc(page.Items, func(n MoverNode) bool { return n.Name == blob && n.Unsupported == "pool_file" }) {
				t.Fatal(page, err)
			}
			r := newMoverRun(t, src.ctx, src.conn, newFakePool(), src.ref, MoverRef{}, "x.txt")
			if r.Node.Unsupported != "pool_file" {
				t.Fatal(r.Node)
			}
			r.Move, r.Checkpoint = true, []byte(`{"Sum":"x"}`)
			if _, err = MoverCopy(src.ctx, r.MoverFile); !errors.Is(err, ErrVirtualBlob) {
				t.Fatal("copy", err)
			}
			copied := r.Dest.(*fakePool).set("x.txt", "bytes", "key-1")
			n := moverPoolObject("x.txt", copied)
			if err = MoverTrash(src.ctx, r.MoverFile, n.MoverNode); !errors.Is(err, ErrVirtualBlob) {
				t.Fatal("trash", err)
			}
		})
	}
	if s3.current("root/"+blob) == nil || drive.files["blob"].Trashed {
		t.Fatal("the pool lost a file")
	}
	for _, key := range []string{blob, "dir/" + blob} {
		p := transferPlan{seen: map[string]bool{}}
		if err := p.scan(t.Context(), c, key, "", false); !errors.Is(err, ErrVirtualBlob) || len(p.nodes) != 0 {
			t.Fatal("legacy plan", err)
		}
		if err := (transferNode{Object: Object{Key: key}}).remove(t.Context(), c); !errors.Is(err, ErrVirtualBlob) {
			t.Fatal("legacy trash", err)
		}
	}
}
