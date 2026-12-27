package connectors

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"runtime"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/google/uuid"
	mega "github.com/t3rm1n4l/go-mega"
)

// The SDK sends encrypted attributes and keys to the API. Echo them on
// commit and persist encrypted chunks in a temporary file for ranged reads.
type megaFixture struct {
	logins, reads atomic.Int32
	quotaError    atomic.Bool
}
type megaTestTransport struct{ http.RoundTripper }

func (tr megaTestTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	// The SDK starts an unbounded polling goroutine at login.
	if r.URL.Path == "/wait" {
		runtime.Goexit()
	}
	return tr.RoundTripper.RoundTrip(r)
}

func testMega(t *testing.T) (*megaConnector, *megaFixture) {
	t.Helper()
	f := new(megaFixture)
	file, err := os.CreateTemp(t.TempDir(), "chunks")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { file.Close() })
	var size int64
	var attr string
	var seq int
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		url := "http://" + r.Host
		switch {
		case r.URL.Path == "/sc":
			json.NewEncoder(w).Encode(mega.Events{W: url + "/wait"})
			return
		case strings.HasPrefix(r.URL.Path, "/put/"):
			pos, _ := strconv.ParseInt(strings.TrimPrefix(r.URL.Path, "/put/"), 10, 64)
			n, err := io.Copy(io.NewOffsetWriter(file, pos), r.Body)
			if err != nil {
				t.Error(err)
			}
			if pos+n == size {
				io.WriteString(w, "handle")
			}
			return
		case strings.HasPrefix(r.URL.Path, "/get/"):
			f.reads.Add(1)
			var start, end int64
			fmt.Sscanf(r.URL.Path, "/get/%d-%d", &start, &end)
			io.Copy(w, io.NewSectionReader(file, start, end-start+1))
			return
		}
		data, _ := io.ReadAll(r.Body)
		var cmds [1]mega.GenericEvent
		if json.Unmarshal(data, &cmds) != nil {
			t.Error("unexpected MEGA command")
			w.WriteHeader(400)
			return
		}
		switch cmds[0].Cmd {
		case "f":
			io.WriteString(w, `[{"f":[{"h":"root","t":2},{"h":"trash","t":4}],"sn":"1"}]`)
		case "uq":
			if f.quotaError.Load() {
				io.WriteString(w, "[-15]")
				return
			}
			io.WriteString(w, `[{"cstrg":11,"mstrg":99}]`)
		case "u":
			var msg [1]mega.UploadMsg
			json.Unmarshal(data, &msg)
			size = msg[0].S
			json.NewEncoder(w).Encode([]mega.UploadResp{{P: url + "/put"}})
		case "p":
			var msg [1]mega.UploadCompleteMsg
			json.Unmarshal(data, &msg)
			n := msg[0].N[0]
			seq++
			node := mega.FSNode{Hash: strconv.Itoa(seq), Parent: msg[0].T, User: "owner", T: n.T, Attr: n.A, Key: "owner:" + n.K, Ts: 10}
			if n.T == mega.FILE {
				node.Sz = size
				attr = n.A
			}
			json.NewEncoder(w).Encode([]mega.UploadCompleteResp{{F: []mega.FSNode{node}}})
		case "g":
			json.NewEncoder(w).Encode([]mega.DownloadResp{{G: url + "/get", Size: uint64(size), Attr: attr}})
		case "a", "m":
			io.WriteString(w, "[0]")
		default:
			t.Error("unexpected MEGA operation")
			w.WriteHeader(400)
		}
	}))
	t.Cleanup(srv.Close)
	return &megaConnector{login: func(*atomic.Bool) (*mega.Mega, error) {
		f.logins.Add(1)
		m := mega.New().SetLogger(nil)
		m.SetClient(&http.Client{Transport: megaTestTransport{http.DefaultTransport}})
		m.SetAPIUrl(srv.URL)
		m.SetHTTPS(false)
		m.SetRetries(0)
		return m, m.LoginWithKeys("test", make([]byte, 16))
	}}, f
}

func TestMegaOperations(t *testing.T) {
	c, f := testMega(t)
	ctx := t.Context()
	change := func(action, key, dst string, want error) {
		t.Helper()
		_, _, err := c.Drive(ctx, DriveOperation{Action: action, Key: key, Destination: dst})
		if !errors.Is(err, want) {
			t.Fatalf("%s %q got %v want %v", action, key, err, want)
		}
	}
	change("folder", "docs", "", nil)
	change("folder", "docs", "", ErrCollision)
	change("folder", "docs/inner", "", nil)
	change("move", "docs", "docs/inner", ErrInvalidPath)
	change("rename", "docs", "../outside", ErrInvalidPath)
	change("move", "docs", "../outside", ErrInvalidPath)
	change("move", "docs", "missing", ErrMissing)
	change("delete", "docs", "", ErrNotSupported)
	if err := c.DeleteObject(ctx, "docs"); err != ErrNotSupported {
		t.Fatal("object delete should refuse directories")
	}
	data := bytes.Repeat([]byte("media"), 120000)
	obj, err := c.PutObject(ctx, "movie.mp4", bytes.NewReader(data), int64(len(data)), "")
	if err != nil || obj.ID == "" || obj.Size != int64(len(data)) {
		t.Fatal("upload", err)
	}
	if stat, err := c.StatObject(ctx, obj.Key); err != nil || stat.ID != obj.ID {
		t.Fatal("stat", err)
	}
	dup := bytes.NewReader(data)
	if _, err := c.PutObject(ctx, obj.Key, dup, obj.Size, ""); !errors.Is(err, errUploadName) || dup.Len() != len(data) {
		t.Fatal("upload conflict")
	}
	for _, tc := range []struct {
		value  string
		lo, hi int
		reads  int32
	}{
		{"", 0, len(data), 3}, {"bytes=131070-131074", 131070, 131075, 2}, {"bytes=-8", len(data) - 8, len(data), 1}, {"bytes=0-511", 0, 512, 1},
	} {
		f.reads.Store(0)
		body, meta, err := c.Drive(ctx, DriveOperation{Action: "download", Key: obj.Key, Range: tc.value, ID: obj.ID})
		if err != nil {
			t.Fatal(err)
		}
		got, err := io.ReadAll(body)
		body.Close()
		if err != nil || !bytes.Equal(got, data[tc.lo:tc.hi]) || meta.Size != obj.Size || f.reads.Load() != tc.reads {
			t.Fatalf("range %s len %d reads %d: %v", tc.value, len(got), f.reads.Load(), err)
		}
	}
	for _, op := range []DriveOperation{
		{Action: "download", Key: obj.Key, Range: "bytes=900000-"},
		{Action: "download", Key: obj.Key, Thumbnail: true},
		{Action: "trash", Key: obj.Key, ID: "stale"},
	} {
		if _, _, err := c.Drive(ctx, op); err == nil {
			t.Fatal("invalid operation accepted")
		}
	}
	first, err := c.ListObjects(ctx, "", "/", "", 1)
	if err != nil || !first.IsTruncated || len(first.FolderObjects) != 1 || first.CommonPrefixes[0] != "docs/" {
		t.Fatal("page one", err)
	}
	second, err := c.ListObjects(ctx, "", "/", first.NextContinuationToken, 1)
	if err != nil || second.IsTruncated || len(second.Objects) != 1 || second.Objects[0].ID != obj.ID {
		t.Fatal("page two", err)
	}
	change("rename", obj.Key, "docs", ErrCollision)
	change("rename", obj.Key, "clip.mp4", nil)
	change("move", "clip.mp4", "docs", nil)
	flat, err := c.ListObjects(ctx, "", "", "", 10)
	if err != nil || len(flat.Objects) != 1 || flat.Objects[0].Key != "docs/clip.mp4" {
		t.Fatal("flat listing", err)
	}
	change("move", "docs/clip.mp4", "", nil)
	c.root = "docs"
	if _, err := c.StatObject(ctx, "clip.mp4"); err != ErrMissing {
		t.Fatal("escaped configured folder")
	}
	change("move", "inner", "../", ErrInvalidPath)
	change("trash", "inner", "", nil)
	c.root = ""
	if err := c.DeleteObject(ctx, "clip.mp4"); err != nil {
		t.Fatal(err)
	}
	if _, err := c.StatObject(ctx, "clip.mp4"); err != ErrMissing {
		t.Fatal("still visible")
	}
	trash, _ := c.client.FS.GetChildren(c.client.FS.GetTrash())
	if len(trash) != 2 {
		t.Fatal("expected both items in trash")
	}
	if _, err := c.client.CreateDir("docs", c.client.FS.GetRoot()); err != nil {
		t.Fatal(err)
	}
	change("trash", "docs", "", ErrCollision)
	if f.logins.Load() != 1 {
		t.Fatal("login repeated")
	}
}

type megaZeros struct{}

func (megaZeros) Read(b []byte) (int, error) { clear(b); return len(b), nil }

func TestMegaUploadLimit(t *testing.T) {
	c, f := testMega(t)
	for _, n := range []int64{-1, 64<<20 + 1} {
		if _, err := c.PutObject(t.Context(), "bad", megaZeros{}, n, ""); err != ErrNotSupported {
			t.Fatal("accepted invalid size")
		}
	}
	if f.logins.Load() != 0 {
		t.Fatal("size check after login")
	}
	for _, n := range []int64{0, 64 << 20} {
		obj, err := c.PutObject(t.Context(), fmt.Sprint(n), megaZeros{}, n, "")
		if err != nil || obj.Size != n {
			t.Fatal(n, err)
		}
	}
	if _, err := c.PutObject(t.Context(), "short", strings.NewReader(""), 10, ""); err == nil {
		t.Fatal("short read")
	}
	if _, err := c.StatObject(t.Context(), "short"); err != ErrMissing {
		t.Fatal("committed partial upload")
	}
}

func TestMegaQuotaAndSession(t *testing.T) {
	c, f := testMega(t)
	for i := 0; i < 2; i++ {
		used, total, err := c.Quota(t.Context())
		if err != nil || used != 11 || total != 99 || f.logins.Load() != 1 {
			t.Fatal("quota or session", err)
		}
	}
	f.quotaError.Store(true)
	if _, _, err := c.Quota(t.Context()); err != ErrDenied {
		t.Fatal("expired session", err)
	}
	f.quotaError.Store(false)
	if _, _, err := c.Quota(t.Context()); err != nil || f.logins.Load() != 2 {
		t.Fatal("login after expiry")
	}
}

func TestMegaScopeAndErrors(t *testing.T) {
	ctx := t.Context()
	c, f := testMega(t)
	for _, key := range []string{"", "/abs", "../x", "a/../b", "a//b", "a/./b", "a\\b", "a\x00b"} {
		if err := c.DeleteObject(ctx, key); err != ErrInvalidPath {
			t.Fatal("bad path accepted")
		}
	}
	if _, err := c.ListObjects(ctx, "../", "/", "", 1); err != ErrInvalidPath {
		t.Fatal("list traversal")
	}
	if _, err := c.ListObjects(ctx, "", "/", "-1", 1); err != ErrInvalidPath {
		t.Fatal("bad token")
	}
	if _, err := c.CreateMultipartUpload(ctx, "a", ""); err != ErrNotSupported {
		t.Fatal("multipart")
	}
	canceled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := c.StatObject(canceled, "a"); err != context.Canceled {
		t.Fatal("cancel ignored")
	}
	if f.logins.Load() != 0 {
		t.Fatal("unexpected login")
	}
	if _, err := newMegaConnector(AccountInput{}, Credentials{}, nil); err == nil {
		t.Fatal("missing credentials")
	}
	if _, err := newMegaConnector(AccountInput{Settings: json.RawMessage(`{"root_prefix":"../x"}`)}, Credentials{"email": "test", "password": "test"}, nil); err != ErrInvalidPath {
		t.Fatal("root traversal")
	}
	registry := Registry{Credentials: func(context.Context, uuid.UUID) ([]byte, error) {
		return []byte(`{"email":"test","password":"test"}`), nil
	}}
	conn, err := registry.For(ctx, AccountInput{}, "mega", "mega")
	if err != nil {
		t.Fatal(err)
	}
	real := conn.(*megaConnector)
	real.login = func(*atomic.Bool) (*mega.Mega, error) { return nil, errors.New("sensitive upstream response") }
	if _, err := real.StatObject(ctx, "a"); err == nil || strings.Contains(err.Error(), "sensitive") {
		t.Fatal("unsafe error")
	}
}

func TestMegaPollRetirement(t *testing.T) {
	for _, expired := range []bool{true, false} {
		retired := new(atomic.Bool)
		retired.Store(expired)
		tr := megaTransport{current: func() bool { return expired }, retired: retired}
		req, _ := http.NewRequest("POST", mega.API_URL+"/sc?sn=1", nil)
		done := make(chan bool, 1)
		go func() {
			defer close(done)
			tr.RoundTrip(req)
			done <- true
		}()
		if <-done {
			t.Fatal("retired poll continued")
		}
	}
}
