package connectors

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"
)

func hides(r *http.Request) bool {
	return r.Method == "POST" && r.URL.Query().Has("delete") || r.Method == "DELETE" && r.URL.Query().Get("versionId") == ""
}

func unhides(r *http.Request) bool { return r.Method == "DELETE" && r.URL.Query().Has("versionId") }

// moved copies a file and leaves the trash step to the test.
func moved(t *testing.T, src string) (*moverEnv, MoverNode) {
	t.Helper()
	dst := "google"
	if src == "google" {
		dst = "s3"
	}
	e := newMoverEnv(t, src, dst, 120)
	copied, err := MoverCopy(e.ctx, e.MoverFile)
	if err != nil {
		t.Fatal(err)
	}
	return e, copied
}

func lose(match func(*http.Request) bool, times int) func(*http.Request) bool {
	return func(r *http.Request) bool {
		if times == 0 || !match(r) {
			return false
		}
		times--
		return true
	}
}

// layout prints the versions of the source, newest first.
func (e *moverEnv) layout() string {
	e.s3.Lock()
	defer e.s3.Unlock()
	var out []string
	for _, v := range e.s3.objects["root/in.bin"] {
		switch {
		case v.marker:
			out = append(out, "marker")
		case len(v.data) == 120:
			out = append(out, "source")
		default:
			out = append(out, string(v.data))
		}
	}
	return strings.Join(out, " ")
}

func TestMoverHideOutcomes(t *testing.T) {
	race := func(e *moverEnv) { e.once(hides, func() { e.s3.put("root/in.bin", []byte("newer"), nil) }) }
	lost := func(e *moverEnv) { e.s3.after = lose(hides, 1) }
	for _, tc := range []struct {
		name, src     string
		prepare       func(e *moverEnv)
		first, second error // second is a retry with the stored proof
		layout        string
		undo          error
		restored      string
	}{
		{"plain", "b2", func(*moverEnv) {}, nil, nil, "marker source", nil, "source"},
		{"plain amazon", "s3", func(*moverEnv) {}, nil, nil, "marker source", nil, "source"},
		{"lost answer", "b2", lost, nil, nil, "marker source", ErrMoverUnconfirmed, "marker source"},
		{"lost answer amazon", "s3", lost, nil, nil, "marker source", ErrMoverUnconfirmed, "marker source"},
		{"race", "b2", race, ErrTransferChanged, ErrTransferChanged, "newer source", ErrMoverUnconfirmed, "newer source"},
		{"race amazon", "s3", race, ErrTransferChanged, ErrTransferChanged, "newer source", ErrCollision, "newer source"},
		{"race and lost answer", "b2", func(e *moverEnv) { race(e); lost(e) }, ErrMoverUnconfirmed, ErrMoverUnconfirmed, "marker newer source", ErrMoverUnconfirmed, "marker newer source"},
		{"race and lost answer amazon", "s3", func(e *moverEnv) { race(e); lost(e) }, ErrTransferChanged, ErrTransferChanged, "newer source", ErrCollision, "newer source"},
		{"race and refused rollback", "b2", func(e *moverEnv) {
			raced, failed := false, false
			e.s3.hook = func(w http.ResponseWriter, r *http.Request) bool {
				e.s3.Lock()
				defer e.s3.Unlock()
				if hides(r) && !raced {
					raced = true
					e.s3.put("root/in.bin", []byte("newer"), nil)
				}
				if unhides(r) && !failed {
					failed = true
					fakeS3Error(w, 500, "InternalError")
					return true
				}
				return false
			}
		}, errMoverUnavailable, ErrTransferChanged, "newer source", ErrMoverUnconfirmed, "newer source"},
		{"refused", "b2", func(e *moverEnv) {
			once := lose(hides, 1)
			e.s3.hook = func(w http.ResponseWriter, r *http.Request) bool {
				if !once(r) {
					return false
				}
				fakeS3Error(w, 503, "SlowDown")
				return true
			}
		}, errMoverUnavailable, nil, "marker source", nil, "source"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e, copied := moved(t, tc.src)
			tc.prepare(e)
			for i, want := range []error{tc.first, tc.second} {
				if err := MoverTrash(e.ctx, e.MoverFile, copied); !errors.Is(err, want) || errors.Is(err, ErrMoverUnconfirmed) != errors.Is(want, ErrMoverUnconfirmed) {
					t.Fatalf("attempt %d: got %v, want %v", i+1, err, want)
				}
			}
			if got := e.layout(); got != tc.layout {
				t.Fatalf("versions %q, want %q", got, tc.layout)
			}
			for range 2 {
				if err := MoverRestore(e.ctx, e.MoverFile); !errors.Is(err, tc.undo) {
					t.Fatalf("undo: got %v, want %v", err, tc.undo)
				}
			}
			if got := e.layout(); got != tc.restored || len(e.drive.named("out.bin")) != 1 {
				t.Fatalf("after undo %q, want %q", got, tc.restored)
			}
		})
	}
}

func TestMoverProofComesFirst(t *testing.T) {
	for _, src := range []string{"google", "s3", "b2"} {
		t.Run(src, func(t *testing.T) {
			e, copied := moved(t, src)
			save := e.SaveProof
			e.SaveProof = func(context.Context, []byte) error { return errMoverStop }
			if err := MoverTrash(e.ctx, e.MoverFile, copied); !errors.Is(err, errMoverStop) || e.drive.files["src"].Trashed || e.layout() != "source" {
				t.Fatal("hidden without a stored proof", err)
			}
			// Gone without a proof is never a finished move.
			e.SaveProof = save
			e.drive.files["src"].Trashed = true
			e.s3.objects["root/in.bin"] = append([]fakeVersion{{id: "foreign", marker: true}}, e.s3.objects["root/in.bin"]...)
			if err := MoverTrash(e.ctx, e.MoverFile, copied); !errors.Is(err, ErrMoverUnconfirmed) {
				t.Fatal(err)
			}
			if err := MoverRestore(e.ctx, e.MoverFile); !errors.Is(err, ErrMoverUnconfirmed) {
				t.Fatal(err)
			}
			if !e.drive.files["src"].Trashed || src != "google" && e.layout() != "marker source" {
				t.Fatal("restored something that was not ours")
			}
		})
	}
}

// The job is canceled while the hide is on its way: the outcome is still read,
// and only the last proof reached the database.
func TestMoverCanceledDuringHide(t *testing.T) {
	e, copied := moved(t, "b2")
	ctx, cancel := context.WithCancel(e.ctx)
	e.once(hides, func() { cancel(); e.s3.put("root/in.bin", []byte("newer"), nil) })
	if err := MoverTrash(ctx, e.MoverFile, copied); !errors.Is(err, ErrTransferChanged) || e.layout() != "newer source" {
		t.Fatal(err, e.layout())
	}
	e, copied = moved(t, "b2")
	saves := 0
	e.SaveProof = func(_ context.Context, p []byte) error {
		if saves++; saves > 1 {
			return errMoverStop
		}
		e.Proof = bytes.Clone(p)
		return nil
	}
	if err := MoverTrash(e.ctx, e.MoverFile, copied); !errors.Is(err, errMoverStop) {
		t.Fatal(err)
	}
	if err := MoverTrash(e.ctx, e.MoverFile, copied); err != nil || e.layout() != "marker source" {
		t.Fatal("restart", err, e.layout())
	}
}

func TestMoverRestoreGuards(t *testing.T) {
	newer := func(e *moverEnv) { e.s3.put("root/in.bin", []byte("newer"), nil) }
	for _, tc := range []struct {
		name, src string
		change    func(e *moverEnv)
		want      error
	}{
		{"b2 newer file", "b2", newer, ErrCollision},
		{"amazon newer file", "s3", newer, ErrCollision},
		{"b2 newer file during undo", "b2", func(e *moverEnv) { e.once(unhides, func() { newer(e) }) }, ErrCollision},
		{"b2 folder took the name", "b2", func(e *moverEnv) { e.s3.put("root/in.bin/x", nil, nil) }, ErrCollision},
		{"b2 deleted again", "b2", func(e *moverEnv) {
			e.s3.objects["root/in.bin"] = append([]fakeVersion{{id: "foreign", marker: true}}, e.s3.objects["root/in.bin"]...)
		}, ErrTransferChanged},
		{"b2 purged", "b2", func(e *moverEnv) { e.s3.objects["root/in.bin"] = e.s3.objects["root/in.bin"][:1] }, ErrMissing},
		{"b2 revoked", "b2", func(e *moverEnv) { e.Authorize = func(context.Context) error { return ErrDenied } }, ErrDenied},
		{"google newer file", "google", func(e *moverEnv) { e.drive.add("other", "home", "in.bin", "text/plain", "x") }, ErrCollision},
		{"google edited", "google", func(e *moverEnv) { e.drive.files["src"].Revision++ }, ErrTransferChanged},
		{"google moved out", "google", func(e *moverEnv) { e.drive.files["src"].Parent = "above" }, ErrMissing},
		{"google purged", "google", func(e *moverEnv) { delete(e.drive.files, "src") }, ErrMissing},
		{"google lost ownership", "google", func(e *moverEnv) { e.drive.files["src"].Foreign = true }, ErrDenied},
		{"google revoked", "google", func(e *moverEnv) { e.Authorize = func(context.Context) error { return ErrDenied } }, ErrDenied},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e, copied := moved(t, tc.src)
			if err := MoverTrash(e.ctx, e.MoverFile, copied); err != nil {
				t.Fatal(err)
			}
			tc.change(e)
			if err := MoverRestore(e.ctx, e.MoverFile); !errors.Is(err, tc.want) {
				t.Fatalf("got %v, want %v", err, tc.want)
			}
			if f := e.drive.files["src"]; tc.src == "google" && f != nil && !f.Trashed {
				t.Fatal("restored anyway")
			}
			if v := e.s3.current("root/in.bin"); tc.src != "google" && v != nil && string(v.data) != "newer" {
				t.Fatal("restored anyway")
			}
			if strings.Contains(tc.name, "newer") && tc.src != "google" && !strings.HasPrefix(e.layout(), "newer") {
				t.Fatal("the newer file is not current", e.layout())
			}
		})
	}
}

func TestMoverRestoreLostAnswer(t *testing.T) {
	for _, src := range []string{"google", "s3", "b2"} {
		t.Run(src, func(t *testing.T) {
			e, copied := moved(t, src)
			patch := func(r *http.Request) bool { return r.Method == "PATCH" }
			e.drive.after = lose(patch, 1)
			_ = MoverTrash(e.ctx, e.MoverFile, copied)
			if err := MoverTrash(e.ctx, e.MoverFile, copied); err != nil {
				t.Fatal(err)
			}
			e.drive.after, e.s3.after = lose(patch, 1), lose(unhides, 1)
			e.Dest = nil // the destination account may be gone
			for range 2 {
				if err := MoverRestore(e.ctx, e.MoverFile); err != nil {
					t.Fatal(err)
				}
			}
			if n, err := MoverStat(e.ctx, e.src, e.Node.Ref); err != nil || n.Version != e.Node.Version {
				t.Fatal(n, err)
			}
			if src == "google" && (e.drive.files["src"].Trashed || e.s3.current("root/target/out.bin") == nil) || src != "google" && e.layout() != "source" {
				t.Fatal("not restored, or the copy is gone")
			}
		})
	}
}
