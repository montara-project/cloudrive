package connectors

import (
	"bytes"
	"context"
	"errors"
	"math/rand/v2"
	"net/http"
	"os"
	"strings"
	"sync/atomic"
	"testing"
)

// The fake S3 honors If-Match on DELETE like Amazon. A live server is judged by
// the real rule.
func init() {
	moverDeletes = func(c *s3Connector) bool {
		return moverAmazon(c) || c.b2Drive == nil && c.endpoint != os.Getenv("TEST_MOVER_S3")
	}
}

func moverBytes(n int) []byte {
	b := make([]byte, n)
	r := rand.NewChaCha8([32]byte{7})
	r.Read(b)
	return b
}

// moverRun is what the queue does: keep the last checkpoint and replay.
type moverRun struct {
	MoverFile
	saves int
	moved atomic.Int64
	stop  func(saves int) error
}

func newMoverRun(t *testing.T, ctx context.Context, src, dst Connector, from, parent MoverRef, name string) *moverRun {
	t.Helper()
	n, err := MoverStat(ctx, src, from)
	if err != nil {
		t.Fatal("source", err)
	}
	r := &moverRun{MoverFile: MoverFile{Key: "key-1", Source: src, Dest: dst, Node: n, Parent: parent, Name: name, Move: n.MoveBlocked != "move_unsupported"}}
	r.Authorize = func(context.Context) error { return nil }
	r.Throttle = func(_ context.Context, n int) error { r.moved.Add(int64(n)); return nil }
	r.Save = func(_ context.Context, cp []byte, _ int64) error {
		r.Checkpoint = bytes.Clone(cp)
		r.saves++
		if r.stop != nil {
			return r.stop(r.saves)
		}
		return nil
	}
	return r
}

var errMoverStop = errors.New("stopped")

type moverPair struct {
	name     string
	ctx      context.Context
	src, dst Connector
	from     MoverRef
	parent   MoverRef
	content  func() [][]byte // current files named out.bin at the destination
	gone     func() bool     // source is in reversible trash
	loseEnd  func()          // the answer to the final write gets lost once
}

func moverPairs(t *testing.T, data []byte) []moverPair {
	google := func(id string) (*fakeDrive, context.Context, *gdriveConnector) {
		d, ctx, c := newFakeDrive(t, id)
		d.add("src", id, "in.bin", "application/x-test", string(data))
		d.add("dir", id, "target", folderMime, "")
		return d, ctx, c
	}
	bucket := func(b2 bool) (*fakeS3, *s3Connector) {
		s, c := newFakeS3(t, b2)
		s.put("root/in.bin", data, http.Header{"Content-Type": {"application/x-test"}, "X-Amz-Meta-Note": {"kept"}}).etag = strings.Repeat("a", 32) + "-2"
		s.put("root/target/", nil, nil)
		return s, c
	}
	var pairs []moverPair
	for _, from := range []string{"google", "s3", "b2"} {
		for _, to := range []string{"google", "s3", "b2"} {
			p := moverPair{name: from + "-" + to, ctx: t.Context()}
			// Both Google fakes share one transport, chosen by the root's drive.
			var gs *fakeDrive
			if from == "google" {
				d, ctx, c := google("srcroot")
				gs, p.ctx, p.src, p.from = d, ctx, c, MoverRef{ID: "src"}
				p.gone = func() bool { return d.files["src"].Trashed }
			} else {
				s, c := bucket(from == "b2")
				p.src, p.from = c, MoverRef{Key: "in.bin"}
				p.gone = func() bool {
					v := s.objects["root/in.bin"]
					return s.current("root/in.bin") == nil && len(v) == 2 && bytes.Equal(v[1].data, data)
				}
			}
			if to == "google" {
				d := gs
				var c *gdriveConnector
				if d == nil {
					d, p.ctx, c = google("srcroot")
				} else {
					c = &gdriveConnector{rootFolder: "dstroot", tokenSrc: p.src.(*gdriveConnector).tokenSrc, paths: map[string]driveFile{}}
					d.add("dstroot", "above", "Other Drive", folderMime, "")
					d.files["dir"].Parent = "dstroot"
				}
				p.dst, p.parent = c, MoverRef{ID: "dir"}
				p.content = func() (out [][]byte) {
					for _, f := range d.named("out.bin") {
						out = append(out, f.Data)
					}
					return out
				}
				p.loseEnd = func() {
					d.after = func(r *http.Request) bool {
						if r.Method == "PUT" && len(d.named("out.bin")) == 1 {
							d.after = nil
							return true
						}
						return false
					}
				}
			} else {
				s, c := bucket(to == "b2")
				p.dst, p.parent = c, MoverRef{Key: "target"}
				p.content = func() (out [][]byte) {
					for _, v := range s.objects["root/target/out.bin"] {
						out = append(out, v.data)
					}
					return out
				}
				p.loseEnd = func() {
					s.after = func(r *http.Request) bool {
						if (r.Method == "PUT" || r.Method == "POST") && s.current("root/target/out.bin") != nil {
							s.after = nil
							return true
						}
						return false
					}
				}
			}
			pairs = append(pairs, p)
		}
	}
	return pairs
}

func (p moverPair) check(t *testing.T, r *moverRun, data []byte) {
	t.Helper()
	copyOnly := strings.HasPrefix(p.name, "b2-")
	if copyOnly {
		r.Move = true
		if _, err := MoverCopy(p.ctx, r.MoverFile); !errors.Is(err, ErrNotSupported) {
			t.Fatal("a B2 move started", err)
		}
		r.Move = false
	}
	copied, err := MoverCopy(p.ctx, r.MoverFile)
	if err != nil {
		t.Fatal("copy", err)
	}
	if got := p.content(); len(got) != 1 || !bytes.Equal(got[0], data) {
		t.Fatalf("destination has %d files or wrong bytes", len(got))
	}
	if p.gone() {
		t.Fatal("source left before trash was requested")
	}
	if copyOnly {
		if err = MoverTrash(p.ctx, r.MoverFile, copied); !errors.Is(err, ErrNotSupported) || p.gone() {
			t.Fatal("B2 source trashed", err)
		}
		return
	}
	if err = MoverTrash(p.ctx, r.MoverFile, copied); err != nil {
		t.Fatal("trash", err)
	}
	if !p.gone() {
		t.Fatal("source is not in reversible trash")
	}
	if err = MoverTrash(p.ctx, r.MoverFile, copied); err != nil {
		t.Fatal("repeated trash", err)
	}
}

func TestMoverEveryDirection(t *testing.T) {
	for _, size := range []int{0, 5, 8 << 20, 17<<20 + 3} {
		data := moverBytes(size)
		for _, p := range moverPairs(t, data) {
			t.Run(p.name+"-"+itoa(int64(size)), func(t *testing.T) {
				t.Parallel()
				p.check(t, newMoverRun(t, p.ctx, p.src, p.dst, p.from, p.parent, "out.bin"), data)
			})
		}
	}
}

// Stop after every checkpoint in turn, as a restart would, then replay.
func TestMoverInterrupted(t *testing.T) {
	data := moverBytes(17<<20 + 3)
	for at := 1; at <= 6; at++ {
		for _, p := range moverPairs(t, data) {
			t.Run(p.name+"-"+itoa(int64(at)), func(t *testing.T) {
				t.Parallel()
				r := newMoverRun(t, p.ctx, p.src, p.dst, p.from, p.parent, "out.bin")
				r.stop = func(n int) error {
					if n == at {
						return errMoverStop
					}
					return nil
				}
				_, err := MoverCopy(p.ctx, r.MoverFile)
				if r.saves >= at && !errors.Is(err, errMoverStop) {
					t.Fatal(err)
				}
				r.stop = nil
				before := r.moved.Load()
				p.check(t, r, data)
				if at == 3 && strings.HasSuffix(p.name, "google") && strings.HasPrefix(p.name, "google") && r.moved.Load()-before > int64(len(data)) {
					t.Fatal("resume started over")
				}
			})
		}
	}
}

func TestMoverLostAnswer(t *testing.T) {
	for _, size := range []int{5, 17<<20 + 3} {
		data := moverBytes(size)
		for _, p := range moverPairs(t, data) {
			t.Run(p.name+"-"+itoa(int64(size)), func(t *testing.T) {
				t.Parallel()
				p.loseEnd()
				r := newMoverRun(t, p.ctx, p.src, p.dst, p.from, p.parent, "out.bin")
				_, _ = MoverCopy(p.ctx, r.MoverFile) // may fail or recover by itself
				p.check(t, r, data)
			})
		}
	}
}

// Even a lost checkpoint must not lead to a second copy.
func TestMoverLostCheckpoint(t *testing.T) {
	data := moverBytes(100)
	for _, p := range moverPairs(t, data) {
		t.Run(p.name, func(t *testing.T) {
			r := newMoverRun(t, p.ctx, p.src, p.dst, p.from, p.parent, "out.bin")
			if _, err := MoverCopy(p.ctx, r.MoverFile); err != nil {
				t.Fatal(err)
			}
			r.Checkpoint = nil
			p.check(t, r, data)
		})
	}
}
