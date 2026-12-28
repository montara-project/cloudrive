package connectors

import (
	"errors"
	"slices"
	"testing"
)

func forcePerms(ids ...string) []map[string]string {
	out := []map[string]string{{"id": "me", "type": "user", "role": "owner"}}
	for _, id := range ids {
		out = append(out, map[string]string{"id": id, "type": "user", "role": "reader"})
	}
	return out
}

// forced plans a shared source and agrees to cut off exactly who uses it now.
func forced(t *testing.T, dst string) *moverEnv {
	e := newMoverEnv(t, "google", dst, 20)
	e.drive.files["src"].Perms = forcePerms("bob", "anyoneWithLink")
	var err error
	if e.Node, err = MoverStat(e.ctx, e.src, e.Node.Ref); err != nil || e.Node.MoveBlocked != "shared" || e.Node.Audience == "" {
		t.Fatal(e.Node, err)
	}
	e.Force = e.Node.Audience
	return e
}

func TestMoverForce(t *testing.T) {
	for _, dst := range []string{"s3", "b2", "google"} {
		t.Run(dst, func(t *testing.T) {
			e := forced(t, dst)
			src := e.drive.files["src"]
			slices.Reverse(src.Perms) // another order is the same audience
			copied, err := MoverCopy(e.ctx, e.MoverFile)
			if err != nil || src.Trashed {
				t.Fatal(err)
			}
			if err = MoverTrash(e.ctx, e.MoverFile, copied); err != nil || !src.Trashed {
				t.Fatal(err)
			}
			// Undo returns the same file, so its sharing returns with it.
			back := e.MoverFile
			back.Dest = nil
			if err = MoverRestore(e.ctx, back); err != nil || src.Trashed || len(src.Perms) != 3 {
				t.Fatal(err, src.Perms)
			}
		})
	}
}

// The consent covers one audience, one version and an owned file.
func TestMoverForceGuards(t *testing.T) {
	for name, tc := range map[string]struct {
		want   error
		change func(e *moverEnv, f *fakeDriveFile)
	}{
		"shared with more":  {ErrMoverAudience, func(_ *moverEnv, f *fakeDriveFile) { f.Perms = forcePerms("bob", "anyoneWithLink", "eve") }},
		"shared with other": {ErrMoverAudience, func(_ *moverEnv, f *fakeDriveFile) { f.Perms = forcePerms("bob", "eve") }},
		"not agreed":        {ErrMoverShared, func(e *moverEnv, _ *fakeDriveFile) { e.Force = "" }},
		"edited":            {ErrTransferChanged, func(_ *moverEnv, f *fakeDriveFile) { f.Revision++ }},
		"owner changed":     {ErrDenied, func(_ *moverEnv, f *fakeDriveFile) { f.Foreign = true }},
	} {
		for _, step := range []string{"copy", "trash"} {
			t.Run(name+" before "+step, func(t *testing.T) {
				e := forced(t, "b2")
				src := e.drive.files["src"]
				var copied MoverNode
				var err error
				if step == "trash" {
					if copied, err = MoverCopy(e.ctx, e.MoverFile); err != nil {
						t.Fatal(err)
					}
				}
				tc.change(e, src)
				if step == "copy" {
					_, err = MoverCopy(e.ctx, e.MoverFile)
				} else {
					err = MoverTrash(e.ctx, e.MoverFile, copied)
				}
				if !errors.Is(err, tc.want) || src.Trashed {
					t.Fatal(err, src.Trashed)
				}
				if step == "copy" && e.s3.current("root/target/out.bin") != nil {
					t.Fatal("copied without consent")
				}
			})
		}
	}
	// Force never reaches the folder itself.
	e := forced(t, "b2")
	dir := e.drive.files["dir"]
	dir.Perms = forcePerms("bob")
	n, err := MoverStat(e.ctx, e.src, MoverRef{ID: "dir"})
	if err != nil {
		t.Fatal(err)
	}
	e.Node, e.Force = n, n.Audience
	if err = MoverTrashFolder(e.ctx, e.MoverFile); !errors.Is(err, ErrMoverShared) || dir.Trashed {
		t.Fatal(err)
	}
}
