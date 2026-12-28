package connectors

import (
	"errors"
	"net/http"
	"testing"
)

func TestMoverB2ConcurrentReplacement(t *testing.T) {
	e := newMoverEnv(t, "b2", "google", 120)
	if !e.Move {
		t.Fatal("expected Move for a versioned B2 file")
	}
	copied, err := MoverCopy(e.ctx, e.MoverFile)
	if err != nil {
		t.Fatal(err)
	}
	e.once(func(r *http.Request) bool { return r.Method == "POST" && r.URL.Query().Has("delete") }, func() { e.s3.put("root/in.bin", []byte("replacement"), nil) })
	if err = MoverTrash(e.ctx, e.MoverFile, copied); !errors.Is(err, ErrTransferChanged) {
		t.Fatal(err)
	}
	e.s3.Lock()
	defer e.s3.Unlock()
	vs := e.s3.objects["root/in.bin"]
	if len(vs) != 2 || vs[0].marker || string(vs[0].data) != "replacement" || len(vs[1].data) != 120 {
		t.Fatal("concurrent replacement hidden or original lost")
	}
}

func TestMoverB2VersioningRequired(t *testing.T) {
	e := newMoverEnv(t, "b2", "google", 120)
	e.s3.versioned = false
	n, err := MoverStat(e.ctx, e.src, e.Node.Ref)
	if err != nil || n.MoveBlocked != "move_unsupported" {
		t.Fatal(n, err)
	}
	if _, err := MoverCopy(e.ctx, e.MoverFile); !errors.Is(err, ErrNotSupported) {
		t.Fatal(err)
	}
}
