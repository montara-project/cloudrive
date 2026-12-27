package connectors

import (
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"cloudrive/api/internal/config"
	"github.com/google/uuid"
)

func setupLocal(t *testing.T) (*localConnector, string) {
	t.Helper()
	root := t.TempDir()
	t.Setenv("LOCAL_STORAGE_ROOT", root)
	dir := filepath.Join(root, "team", "docs")
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	r := Registry{Credentials: func(context.Context, uuid.UUID) ([]byte, error) { return []byte(`{"subfolder":"team/docs"}`), nil }}
	conn, err := r.For(t.Context(), AccountInput{ID: uuid.New()}, "local", "local")
	if err != nil {
		t.Fatal(err)
	}
	return conn.(*localConnector), dir
}

func TestLocalDisabled(t *testing.T) {
	c, dir := setupLocal(t)
	for _, root := range []string{"", ".", "relative", "/", filepath.Join(dir, "missing")} {
		t.Setenv("LOCAL_STORAGE_ROOT", root)
		if config.LocalStorageRoot() != "" {
			t.Error(root)
		}
		if _, err := NewLocalConnector(Credentials{"subfolder": "team/docs"}); err == nil {
			t.Error(root)
		}
		if _, err := c.ListObjects(t.Context(), "", "/", "", 5); err == nil {
			t.Fatal("cached connector still active")
		}
	}
}

func TestLocalDrive(t *testing.T) {
	c, _ := setupLocal(t)
	ctx := t.Context()
	run := func(action, key, dest string) {
		t.Helper()
		if _, _, err := c.Drive(ctx, DriveOperation{Action: action, Key: key, Destination: dest}); err != nil {
			t.Fatal(action, key, err)
		}
	}
	run("folder", "a", "")
	run("folder", "b", "")
	key := "猫 +%# '🦊'.txt"
	upload := DriveOperation{Action: "upload", Key: key, Body: strings.NewReader("abcdef"), Size: 6}
	if _, _, err := c.Drive(ctx, upload); err != nil {
		t.Fatal(err)
	}
	if _, _, err := c.Drive(ctx, upload); !errors.Is(err, errUploadName) {
		t.Fatal(err)
	}
	obj, err := c.StatObject(ctx, key)
	if err != nil || obj.Size != 6 || !strings.HasPrefix(obj.ContentType, "text/plain") {
		t.Fatal(obj, err)
	}
	for header, want := range map[string]string{"": "abcdef", "bytes=2-4": "cde", "bytes=-2": "ef", "bytes=4-99": "ef", "bytes=6-": "", "bytes=3-1": ""} {
		body, obj, err := c.Drive(ctx, DriveOperation{Action: "download", Key: key, Range: header})
		if want == "" {
			if !errors.Is(err, ErrInvalidPath) {
				t.Fatal(header, err)
			}
			continue
		}
		if err != nil {
			t.Fatal(err)
		}
		got, err := io.ReadAll(body)
		body.Close()
		if err != nil || string(got) != want || obj.Size != 6 {
			t.Fatal(header, string(got), obj, err)
		}
	}
	page, err := c.ListObjects(ctx, "", "/", "", 2)
	if err != nil || !page.IsTruncated || strings.Join(page.CommonPrefixes, ",") != "a/,b/" {
		t.Fatal(page, err)
	}
	page, err = c.ListObjects(ctx, "", "/", page.NextContinuationToken, 2)
	if err != nil || page.IsTruncated || len(page.Objects) != 1 || page.Objects[0].Key != key {
		t.Fatal(page, err)
	}
	if _, err = c.ListObjects(ctx, "", "/", "bad", 1); err == nil {
		t.Fatal("invalid cursor")
	}
	run("rename", key, "renamed")
	run("move", "renamed", "a")
	run("move", "a", "b")
	run("rename", "b/a", "child")
	if _, _, err = c.Drive(ctx, DriveOperation{Action: "delete", Key: "b"}); err == nil {
		t.Fatal("recursive delete")
	}
	run("move", "b/child/renamed", "")
	run("delete", "b/child", "")
	run("delete", "b", "")
	run("delete", "renamed", "")
	if _, err = c.StatObject(ctx, "renamed"); !errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
	if q, ok := any(c).(interface {
		Quota() (uint64, uint64, string, error)
	}); ok {
		total, used, group, err := q.Quota()
		if err != nil || total == 0 || total < used || group == "" {
			t.Fatal(total, used, group, err)
		}
	}
}

func TestLocalUploadCleanup(t *testing.T) {
	c, dir := setupLocal(t)
	ctx := t.Context()
	if _, err := c.PutObject(ctx, "keep", strings.NewReader("old"), 3, ""); err != nil {
		t.Fatal(err)
	}
	for _, size := range []int64{1, 8, -1, 64<<20 + 1} {
		if _, err := c.PutObject(ctx, "keep", strings.NewReader("new"), size, ""); err == nil {
			t.Error(size)
		}
	}
	if _, _, err := c.Drive(ctx, DriveOperation{Action: "upload", Key: "half", Size: 10, Body: strings.NewReader("half")}); err == nil {
		t.Fatal("short upload")
	}
	entries, err := os.ReadDir(dir)
	if err != nil || len(entries) != 1 || entries[0].Name() != "keep" {
		t.Fatal(entries, err)
	}
	body, _, err := c.GetObject(ctx, "keep")
	if err != nil {
		t.Fatal(err)
	}
	data, err := io.ReadAll(body)
	body.Close()
	if err != nil || string(data) != "old" {
		t.Fatal(string(data), err)
	}
	if err = c.DeleteObject(ctx, "keep"); err != nil {
		t.Fatal(err)
	}
}

func TestLocalConfinement(t *testing.T) {
	c, dir := setupLocal(t)
	ctx := t.Context()
	outside := t.TempDir()
	secret := filepath.Join(outside, "secret")
	if err := os.WriteFile(secret, []byte("safe"), 0600); err != nil {
		t.Fatal(err)
	}
	for link, target := range map[string]string{"file": secret, "parent": outside, "relative": "../.."} {
		if err := os.Symlink(target, filepath.Join(dir, link)); err != nil {
			t.Fatal(err)
		}
	}
	page, err := c.ListObjects(ctx, "", "/", "", 10)
	if err != nil || len(page.Objects)+len(page.CommonPrefixes) != 0 {
		t.Fatal(page, err)
	}
	if _, err = c.PutObject(ctx, "source", strings.NewReader("ok"), 2, ""); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"", ".", "..", "../x", "x/../source", secret, "/tmp", "C:/temp", "a\\b", "a//b", "a\x00b", "a\nb", "file", "parent", "parent/secret", "parent/new", "relative", "relative/team/docs/source", localTempPrefix + "test"} {
		if _, err = NewLocalConnector(Credentials{"subfolder": key}); err == nil {
			t.Errorf("account %q", key)
		}
		for _, action := range []string{"download", "delete", "folder", "upload", "move", "rename"} {
			op := DriveOperation{Action: action, Key: key, Body: strings.NewReader("x"), Size: 1}
			if action == "rename" || action == "move" {
				if key == "" {
					continue
				}
				op.Key = "source"
				op.Destination = key
			}
			if body, _, err := c.Drive(ctx, op); err == nil {
				if body != nil {
					body.Close()
				}
				t.Fatalf("%s %q", action, key)
			}
		}
		if _, err = c.PutObject(ctx, key, strings.NewReader("x"), 1, ""); err == nil {
			t.Fatal(key)
		}
	}
	for _, prefix := range []string{"../", "/", "parent/", "relative/", "file/"} {
		if _, err = c.ListObjects(ctx, prefix, "/", "", 1); err == nil {
			t.Fatal(prefix)
		}
	}
	if err := os.Rename(dir, dir+".old"); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, dir); err != nil {
		t.Fatal(err)
	}
	if _, err = c.StatObject(ctx, "secret"); err == nil {
		t.Fatal("replaced account")
	}
	if _, err = NewLocalConnector(Credentials{"subfolder": "team/docs"}); err == nil {
		t.Fatal("symlink account")
	}
	data, err := os.ReadFile(secret)
	if err != nil || string(data) != "safe" {
		t.Fatal(err, string(data))
	}
	entries, err := os.ReadDir(outside)
	if err != nil || len(entries) != 1 {
		t.Fatal(entries, err)
	}
}

func TestLocalUploadLimit(t *testing.T) {
	c, dir := setupLocal(t)
	// A sparse source keeps the test's memory use independent of the limit.
	f, err := os.CreateTemp(t.TempDir(), "source")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	const size = 64 << 20
	if err = f.Truncate(size); err != nil {
		t.Fatal(err)
	}
	if _, _, err = c.Drive(t.Context(), DriveOperation{Action: "upload", Key: "full", Body: f, Size: size}); err != nil {
		t.Fatal(err)
	}
	if info, err := os.Stat(filepath.Join(dir, "full")); err != nil || info.Size() != size {
		t.Fatal(info, err)
	}
}

func TestLocalUploadParentReplaced(t *testing.T) {
	c, dir := setupLocal(t)
	original := filepath.Join(dir, "parent")
	if err := os.Mkdir(original, 0700); err != nil {
		t.Fatal(err)
	}
	outside := t.TempDir()
	r, w := io.Pipe()
	defer r.Close()
	defer w.Close()
	done := make(chan error, 1)
	go func() {
		_, _, err := c.Drive(t.Context(), DriveOperation{Action: "upload", Key: "parent/file", Body: r, Size: 2})
		r.CloseWithError(err)
		done <- err
	}()
	if _, err := w.Write([]byte("a")); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(original, original+".old"); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, original); err != nil {
		t.Fatal(err)
	}
	if _, err := w.Write([]byte("b")); err != nil {
		t.Fatal(err)
	}
	w.Close()
	if err := <-done; err == nil {
		t.Fatal("published despite parent replacement")
	}
	for _, path := range []string{outside, original + ".old"} {
		if files, err := os.ReadDir(path); err != nil || len(files) != 0 {
			t.Fatal(files, err)
		}
	}
}

func TestLocalReplaceRechecksFile(t *testing.T) {
	c, dir := setupLocal(t)
	name := filepath.Join(dir, "file")
	if err := os.WriteFile(name, []byte("original"), 0600); err != nil {
		t.Fatal(err)
	}
	r, w := io.Pipe()
	defer w.Close()
	done := make(chan error, 1)
	go func() {
		_, _, err := c.Drive(t.Context(), DriveOperation{Action: "upload", Replace: true, Key: "file", Size: 1, Body: r})
		r.CloseWithError(err)
		done <- err
	}()
	if _, err := w.Write([]byte("x")); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(name, name+".old"); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(name, []byte("new"), 0600); err != nil {
		t.Fatal(err)
	}
	w.Close()
	if err := <-done; !errors.Is(err, ErrCollision) {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(name); err != nil || string(data) != "new" {
		t.Fatal(string(data), err)
	}
}
