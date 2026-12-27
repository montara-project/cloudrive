package connectors

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"testing"
	"time"

	smb2 "github.com/cloudsoda/go-smb2"
)

// Preserve mtime too, forcing the second read to catch a mixed-version copy.
func TestTransfer702TornRead(t *testing.T) {
	for _, move := range []bool{false, true} {
		for _, before := range []bool{false, true} {
			src, dir := setupLocal(t)
			if e := os.Mkdir(filepath.Join(dir, "dest"), 0700); e != nil {
				t.Fatal(e)
			}
			dst := &localConnector{folder: "team/docs/dest"}
			file := filepath.Join(dir, "sample")
			transferTestWrite(t, file, strings702('A'))
			info, e := os.Stat(file)
			if e != nil {
				t.Fatal(e)
			}
			r := transferTestRequest("sample")
			r.Move = move
			changed := false
			r.Progress = func(_ string, n, _ int64, _, _ int) {
				if changed || !before && n == 0 {
					return
				}
				changed = true
				if before {
					if e := os.Rename(file, file+".old"); e != nil {
						t.Fatal(e)
					}
				}
				transferTestWrite(t, file, strings702('B'))
				if e := os.Chtimes(file, info.ModTime(), info.ModTime()); e != nil {
					t.Fatal(e)
				}
			}
			e = Transfer(t.Context(), src, dst, r)
			if !errors.Is(e, ErrTransferChanged) {
				t.Fatalf("move=%v before=%v err=%v", move, before, e)
			}
			if b, e := os.ReadFile(file); e != nil || string(b) != strings702('B') {
				t.Fatal("source changed", e)
			}
			if before {
				if _, e = os.Stat(filepath.Join(dir, "dest/sample")); !errors.Is(e, os.ErrNotExist) {
					t.Fatal("opened changed source")
				}
			}
		}
	}
}
func strings702(v byte) string { return string(bytes.Repeat([]byte{v}, 300<<10)) }

func TestTransfer702SMBStage(t *testing.T) {
	for _, mode := range []string{"cancel-read", "timeout-read", "cancel-publish", "timeout-publish", "short"} {
		t.Run(mode, func(t *testing.T) {
			dir := t.TempDir()
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			var stop context.CancelFunc
			if mode == "timeout-read" || mode == "timeout-publish" {
				ctx, stop = context.WithTimeout(ctx, 100*time.Millisecond)
				defer stop()
			}
			var final bytes.Buffer
			reader := &transferReader{ctx: ctx, r: bytes.NewBufferString("complete"), progress: func(int64) {
				if mode == "cancel-read" {
					cancel()
				}
				if mode == "timeout-read" {
					<-ctx.Done()
				}
			}}
			size := int64(8)
			if mode == "short" {
				size++
			}
			err := stageTransfer702(ctx, dir, reader, size, func(commit context.Context, f *os.File) error {
				if _, e := io.CopyN(&final, f, 2); e != nil {
					return e
				}
				if mode == "timeout-publish" {
					<-ctx.Done()
				} else {
					cancel()
				}
				if commit.Err() != nil {
					return commit.Err()
				}
				_, e := io.Copy(&final, f)
				return e
			})
			if err == nil {
				t.Fatal("expected failure")
			}
			if mode == "cancel-publish" || mode == "timeout-publish" {
				if final.String() != "complete" {
					t.Fatal("truncated publish")
				}
			} else if final.Len() != 0 {
				t.Fatal("unexpected publish")
			}
			if files, e := os.ReadDir(dir); e != nil || len(files) != 0 {
				t.Fatal("stage leaked")
			}
		})
	}
	initial := &smb2.FileStat{CreationTime: time.Now()}
	replacement := &smb2.FileStat{CreationTime: initial.CreationTime.Add(time.Second), EndOfFile: 2}
	if sameSMB702(initial, replacement, 2) {
		t.Fatal("replacement must survive")
	}
}
