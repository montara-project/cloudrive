package connectors

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"
)

type moverCase struct {
	name     string
	src, dst string // google, s3 or b2
	want     error
	size     int
	prepare  func(e *moverEnv)
	kept     string // foreign content that must stay current at the destination
}

type moverEnv struct {
	*moverRun
	t      *testing.T
	ctx    context.Context
	drive  *fakeDrive
	s3     *fakeS3
	src, d Connector
}

func newMoverEnv(t *testing.T, src, dst string, size int) *moverEnv {
	e := &moverEnv{t: t, ctx: t.Context()}
	data := moverBytes(size)
	drive, ctx, g := newFakeDrive(t, "home")
	drive.add("src", "home", "in.bin", "application/x-test", string(data))
	drive.add("dir", "home", "target", folderMime, "")
	e.drive, e.ctx = drive, ctx
	s, c := newFakeS3(t, src == "b2" || dst == "b2")
	s.put("root/in.bin", data, nil)
	s.put("root/target/", nil, nil)
	e.s3 = s
	pick := func(kind string) Connector {
		if kind == "google" {
			return g
		}
		return c
	}
	from, parent := MoverRef{Key: "in.bin"}, MoverRef{Key: "target"}
	if src == "google" {
		from = MoverRef{ID: "src"}
	}
	if dst == "google" {
		parent = MoverRef{ID: "dir"}
	}
	e.src, e.d = pick(src), pick(dst)
	e.moverRun = newMoverRun(t, ctx, e.src, e.d, from, parent, "out.bin")
	return e
}

// once runs f before the first request that match accepts.
func (e *moverEnv) once(match func(*http.Request) bool, f func()) {
	done := false
	e.s3.hook = func(_ http.ResponseWriter, r *http.Request) bool {
		if !done && match(r) {
			done = true
			e.s3.Lock()
			defer e.s3.Unlock()
			f()
		}
		return false
	}
}

func writes(r *http.Request) bool {
	return strings.HasSuffix(r.URL.Path, "/out.bin") && (r.Method == "PUT" && !r.URL.Query().Has("partNumber") || r.Method == "POST" && r.URL.Query().Has("uploadId"))
}

// Nothing here may replace foreign data or lose the source.
func TestMoverNeverOverwrites(t *testing.T) {
	const big = 9 << 20
	foreign := func(e *moverEnv) { e.s3.put("root/target/out.bin", []byte("theirs"), nil) }
	race := func(e *moverEnv) { e.once(writes, func() { foreign(e) }) }
	for _, tc := range []moverCase{
		{name: "s3 exists", src: "google", dst: "s3", want: ErrCollision, prepare: foreign, kept: "theirs"},
		{name: "b2 exists", src: "google", dst: "b2", want: ErrCollision, prepare: foreign, kept: "theirs"},
		{name: "s3 race", src: "google", dst: "s3", want: ErrCollision, prepare: race, kept: "theirs"},
		{name: "s3 race multipart", src: "google", dst: "s3", size: big, want: ErrCollision, prepare: race, kept: "theirs"},
		{name: "b2 race", src: "google", dst: "b2", want: ErrCollision, prepare: race, kept: "theirs"},
		{name: "b2 race multipart", src: "google", dst: "b2", size: big, want: ErrCollision, prepare: race, kept: "theirs"},
		{name: "s3 race ignored header", src: "google", dst: "s3", want: ErrCollision, kept: "theirs", prepare: func(e *moverEnv) { e.s3.conditional = false; e.s3.t = &testing.T{}; race(e) }},
		{name: "b2 unversioned", src: "google", dst: "b2", want: ErrNotSupported, prepare: func(e *moverEnv) { e.s3.versioned = false }},
		{name: "s3 unversioned without conditions", src: "google", dst: "s3", want: ErrNotSupported, prepare: func(e *moverEnv) { e.s3.versioned, e.s3.conditional = false, false }},
		{name: "s3 unversioned race", src: "google", dst: "s3", want: ErrCollision, kept: "theirs", prepare: func(e *moverEnv) { e.s3.versioned = false; race(e) }},
		{name: "s3 folder has the name", src: "google", dst: "s3", want: ErrCollision, prepare: func(e *moverEnv) { e.s3.put("root/target/out.bin/x", nil, nil) }},
		{name: "google exists", src: "s3", dst: "google", want: ErrCollision, prepare: func(e *moverEnv) { e.drive.add("theirs", "dir", "out.bin", "text/plain", "theirs") }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e := newMoverEnv(t, tc.src, tc.dst, max(tc.size, 20))
			tc.prepare(e)
			if _, err := MoverCopy(e.ctx, e.MoverFile); !errors.Is(err, tc.want) {
				t.Fatalf("got %v, want %v", err, tc.want)
			}
			now := e.s3.current("root/target/out.bin")
			if tc.kept != "" && (now == nil || string(now.data) != tc.kept) || tc.kept == "" && now != nil {
				t.Fatal("destination was changed")
			}
			if e.s3.lost > 0 || e.drive.files["src"].Trashed || e.s3.current("root/in.bin") == nil {
				t.Fatal("data was lost")
			}
			for k := range e.s3.objects {
				if strings.Contains(k, ".cloudrive-check") {
					t.Fatal("the check object was left behind")
				}
			}
			if tc.dst == "google" && len(e.drive.named("out.bin")) != 1 {
				t.Fatal("a duplicate was created")
			}
		})
	}
}

// A preview, or a job that lost its approval, may not write the check object.
func TestMoverCheckObjectNeedsApproval(t *testing.T) {
	e := newMoverEnv(t, "google", "s3", 20)
	e.s3.versioned = false
	puts := 0
	e.s3.hook = func(_ http.ResponseWriter, r *http.Request) bool {
		if r.Method != "GET" && r.Method != "HEAD" {
			puts++
		}
		return false
	}
	if _, err := MoverStat(e.ctx, e.d, MoverRef{Key: "in.bin"}); err != nil {
		t.Fatal(err)
	}
	if _, err := MoverList(e.ctx, e.d, MoverRef{}, ""); err != nil {
		t.Fatal(err)
	}
	if err := MoverCheckMove(e.ctx, e.MoverFile); err != nil {
		t.Fatal(err)
	}
	e.Authorize = func(context.Context) error { return ErrDenied }
	if _, err := MoverCopy(e.ctx, e.MoverFile); !errors.Is(err, ErrDenied) || puts != 0 {
		t.Fatal(err, puts)
	}
	e.Authorize = func(context.Context) error { return nil }
	if _, err := MoverCopy(e.ctx, e.MoverFile); err != nil || puts != 4 { // two checks, cleanup, copy
		t.Fatal(err, puts)
	}
}

func TestMoverRefusals(t *testing.T) {
	file := func(e *moverEnv) *fakeDriveFile { return e.drive.files["src"] }
	restat := func(e *moverEnv) { e.Node, _ = MoverStat(e.ctx, e.src, e.Node.Ref) }
	user := func(id, role string) map[string]string {
		return map[string]string{"id": id, "type": "user", "role": role}
	}
	for _, tc := range []moverCase{
		{name: "native", src: "google", dst: "s3", want: ErrTransferNative, prepare: func(e *moverEnv) { file(e).Mime = "application/vnd.google-apps.document"; restat(e) }},
		{name: "shortcut", src: "google", dst: "s3", want: ErrTransferNative, prepare: func(e *moverEnv) { file(e).Mime = "application/vnd.google-apps.shortcut"; restat(e) }},
		{name: "no download", src: "google", dst: "s3", want: ErrDenied, prepare: func(e *moverEnv) { file(e).NoDownload = true; restat(e) }},
		{name: "not owned", src: "google", dst: "s3", want: ErrDenied, prepare: func(e *moverEnv) { file(e).Foreign = true }},
		{name: "outside the root", src: "google", dst: "s3", want: ErrMissing, prepare: func(e *moverEnv) { file(e).Parent = "above" }},
		{name: "outside target", src: "s3", dst: "google", want: ErrMissing, prepare: func(e *moverEnv) { e.drive.files["dir"].Parent = "above" }},
		{name: "changed since the plan", src: "google", dst: "s3", want: ErrTransferChanged, prepare: func(e *moverEnv) { file(e).Data = []byte("new"); file(e).Revision++ }},
		{name: "shared to s3", src: "google", dst: "s3", want: ErrMoverShared, prepare: func(e *moverEnv) {
			file(e).Perms = []map[string]string{user("me", "owner"), user("bob", "reader")}
		}},
		{name: "shared, target lacks bob", src: "google", dst: "google", want: ErrMoverShared, prepare: func(e *moverEnv) {
			file(e).Perms = []map[string]string{user("me", "owner"), user("bob", "reader")}
			e.drive.files["dir"].Perms = []map[string]string{user("me", "owner")}
		}},
		{name: "shared, target weakens bob", src: "google", dst: "google", want: ErrMoverShared, prepare: func(e *moverEnv) {
			file(e).Perms = []map[string]string{user("me", "owner"), user("bob", "writer")}
			e.drive.files["dir"].Perms = []map[string]string{user("me", "owner"), user("bob", "reader")}
		}},
		{name: "link", src: "google", dst: "google", want: ErrMoverShared, prepare: func(e *moverEnv) {
			p := []map[string]string{user("me", "owner"), {"id": "anyoneWithLink", "type": "anyone", "role": "reader"}}
			file(e).Perms, e.drive.files["dir"].Perms = p, p
		}},
		{name: "full drive", src: "s3", dst: "google", want: ErrPoolStorageFull, prepare: func(e *moverEnv) {
			e.drive.hook = func(r *http.Request) *http.Response {
				if r.Method != "POST" {
					return nil
				}
				resp, _ := driveReply(403, `{"error":{"errors":[{"reason":"storageQuotaExceeded"}]}}`)
				return resp
			}
		}},
		{name: "full bucket", src: "google", dst: "s3", want: ErrPoolStorageFull, prepare: func(e *moverEnv) {
			e.s3.hook = func(w http.ResponseWriter, r *http.Request) bool {
				if writes(r) {
					fakeS3Error(w, 403, "QuotaExceeded")
				}
				return writes(r)
			}
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e := newMoverEnv(t, tc.src, tc.dst, 20)
			tc.prepare(e)
			if _, err := MoverCopy(e.ctx, e.MoverFile); !errors.Is(err, tc.want) {
				t.Fatalf("got %v, want %v", err, tc.want)
			}
			if file(e).Trashed || len(e.drive.named("out.bin")) != 0 || e.s3.current("root/target/out.bin") != nil {
				t.Fatal("something was written or removed")
			}
		})
	}
}

// Everyone on the source keeps access in the destination folder.
func TestMoverSharedFolderKeepsAccess(t *testing.T) {
	e := newMoverEnv(t, "google", "google", 20)
	p := []map[string]string{{"id": "me", "type": "user", "role": "owner"}, {"id": "bob", "type": "user", "role": "reader"}}
	e.drive.files["src"].Perms, e.drive.files["dir"].Perms = p, p
	if err := MoverCheckMove(e.ctx, e.MoverFile); err != nil {
		t.Fatal(err)
	}
	copied, err := MoverCopy(e.ctx, e.MoverFile)
	if err != nil {
		t.Fatal(err)
	}
	// Access is decided on the copy itself, not on what the folder promised.
	if err = MoverTrash(e.ctx, e.MoverFile, copied); !errors.Is(err, ErrMoverShared) || e.drive.files["src"].Trashed {
		t.Fatal(err)
	}
	e.drive.files[copied.Ref.ID].Perms = p
	if err = MoverTrash(e.ctx, e.MoverFile, copied); err != nil || !e.drive.files["src"].Trashed {
		t.Fatal(err)
	}
}

func TestMoverTrashGuards(t *testing.T) {
	for name, tc := range map[string]struct {
		src, dst string
		damage   func(e *moverEnv, copied MoverNode)
	}{
		"google copy gone":        {"s3", "google", func(e *moverEnv, c MoverNode) { delete(e.drive.files, c.Ref.ID) }},
		"google copy trashed":     {"s3", "google", func(e *moverEnv, c MoverNode) { e.drive.files[c.Ref.ID].Trashed = true }},
		"google copy edited":      {"s3", "google", func(e *moverEnv, c MoverNode) { e.drive.files[c.Ref.ID].Data = []byte("x") }},
		"s3 copy replaced":        {"google", "s3", func(e *moverEnv, _ MoverNode) { e.s3.put("root/target/out.bin", []byte("x"), nil) }},
		"google source moved out": {"google", "s3", func(e *moverEnv, _ MoverNode) { e.drive.files["src"].Parent = "above" }},
		"google source edited":    {"google", "s3", func(e *moverEnv, _ MoverNode) { e.drive.files["src"].Revision++ }},
		"s3 source replaced":      {"s3", "google", func(e *moverEnv, _ MoverNode) { e.s3.put("root/in.bin", []byte("x"), nil) }},
		"no proof":                {"google", "s3", func(e *moverEnv, _ MoverNode) { e.Checkpoint = nil }},
		"versioning turned off":   {"s3", "google", func(e *moverEnv, _ MoverNode) { e.s3.versioned = false }},
		"revoked":                 {"google", "s3", func(e *moverEnv, _ MoverNode) { e.Authorize = func(context.Context) error { return ErrDenied } }},
	} {
		t.Run(name, func(t *testing.T) {
			e := newMoverEnv(t, tc.src, tc.dst, 20)
			copied, err := MoverCopy(e.ctx, e.MoverFile)
			if err != nil {
				t.Fatal(err)
			}
			tc.damage(e, copied)
			if err = MoverTrash(e.ctx, e.MoverFile, copied); err == nil {
				t.Fatal("trashed without proof")
			}
			if f := e.drive.files["src"]; f != nil && f.Trashed || e.s3.current("root/in.bin") == nil {
				t.Fatal("the source is gone")
			}
		})
	}
}

// Stored bytes that differ must fail, stay failed, and not multiply.
func TestMoverCorruption(t *testing.T) {
	for _, dst := range []string{"google", "s3", "b2"} {
		for _, size := range []int{20, 9 << 20} {
			t.Run(dst+itoa(int64(size)), func(t *testing.T) {
				src := map[string]string{"google": "s3", "s3": "google", "b2": "google"}[dst]
				e := newMoverEnv(t, src, dst, size)
				e.drive.after = func(*http.Request) bool {
					for _, f := range e.drive.named("out.bin") {
						f.Data = append([]byte{f.Data[0] ^ 1}, f.Data[1:]...)
						e.drive.after = nil
					}
					return false
				}
				e.s3.after = func(*http.Request) bool {
					e.s3.Lock()
					defer e.s3.Unlock()
					if v := e.s3.current("root/target/out.bin"); v != nil {
						v.data = append([]byte{v.data[0] ^ 1}, v.data[1:]...)
						v.etag = strings.Repeat("b", 32)
						e.s3.after = nil
					}
					return false
				}
				for range 2 {
					if _, err := MoverCopy(e.ctx, e.MoverFile); !errors.Is(err, ErrTransferChanged) {
						t.Fatal(err)
					}
				}
				if n := len(e.drive.named("out.bin")) + len(e.s3.objects["root/target/out.bin"]); n != 1 || e.drive.files["src"].Trashed {
					t.Fatal("copies", n)
				}
			})
		}
	}
}

// The source changes while its bytes are on the way.
func TestMoverSourceChangesDuringCopy(t *testing.T) {
	for _, src := range []string{"google", "s3"} {
		e := newMoverEnv(t, src, map[string]string{"google": "s3", "s3": "google"}[src], 17<<20)
		e.stop = func(n int) error {
			if n == 3 {
				e.drive.files["src"].Data, e.drive.files["src"].Revision = moverBytes(17<<20-1), 2
				e.s3.put("root/in.bin", moverBytes(17<<20-1), nil)
			}
			return nil
		}
		if _, err := MoverCopy(e.ctx, e.MoverFile); !errors.Is(err, ErrTransferChanged) {
			t.Fatal(src, err)
		}
	}
}

func TestMoverAbandonAndCancel(t *testing.T) {
	for _, dst := range []string{"google", "s3"} {
		e := newMoverEnv(t, map[string]string{"google": "s3", "s3": "google"}[dst], dst, 17<<20)
		ctx, cancel := context.WithCancel(e.ctx)
		e.stop = func(n int) error {
			if n == 3 {
				cancel()
			}
			return nil
		}
		if _, err := MoverCopy(ctx, e.MoverFile); !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
		if len(e.drive.uploads)+len(e.s3.uploads) != 1 {
			t.Fatal("no open upload to abandon")
		}
		for range 2 {
			if err := MoverAbandon(e.ctx, e.MoverFile); err != nil {
				t.Fatal(err)
			}
		}
		if len(e.drive.uploads)+len(e.s3.uploads) != 0 {
			t.Fatal("upload still open")
		}
	}
}
