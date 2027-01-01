package handlers

import (
	"bytes"
	"fmt"
	"io"
	"net"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func TestValidPoolChunk(t *testing.T) {
	for _, tc := range []struct {
		n, left int64
		want    bool
	}{
		{poolChunkMax, 20 * mib, true}, {poolChunkUnit, 20 * mib, true}, {7, 7, true}, {0, 0, true},
		{poolChunkUnit, 7, false}, {mib + 1, 20 * mib, false}, {7, 8, false}, {0, 8, false},
	} {
		if got := validPoolChunk(tc.n, tc.left); got != tc.want {
			t.Errorf("%d of %d: %v", tc.n, tc.left, got)
		}
	}
}

// A connection that drops in the middle of a chunk can be retried, an
// oversized or unmeasured one cannot.
func TestPoolChunkRejections(t *testing.T) {
	api := fiber.New(fiber.Config{StreamRequestBody: true, BodyLimit: 2 * mib})
	api.Put("/", func(c fiber.Ctx) error {
		_, err := readPoolChunk(c)
		return c.SendString(fmt.Sprint(err))
	})
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	go func() { _ = api.Listener(ln, fiber.ListenConfig{DisableStartupMessage: true}) }()
	t.Cleanup(func() { _ = api.Shutdown() })
	for head, want := range map[string]string{
		"Content-Length: 4194304":                         io.ErrUnexpectedEOF.Error(),
		fmt.Sprintf("Content-Length: %d", 8*mib+1):        errPoolChunkSize.Error(),
		"Transfer-Encoding: chunked\r\nX-Pad: unmeasured": errPoolChunkSize.Error(),
	} {
		conn, err := net.Dial("tcp", ln.Addr().String())
		if err != nil {
			t.Fatal(err)
		}
		fmt.Fprintf(conn, "PUT / HTTP/1.1\r\nHost: x\r\n%s\r\n\r\n%s", head, "400\r\n"+strings.Repeat("x", 1<<16))
		_ = conn.(*net.TCPConn).CloseWrite()
		if raw, _ := io.ReadAll(conn); !bytes.Contains(raw, []byte(want)) {
			t.Errorf("%s: %q", head, raw)
		}
		conn.Close()
	}
}

// The browser sends smaller chunks after a failure, although Google may
// already hold all or part of the larger one.
func TestPoolUploadSmallerRetryPostgres(t *testing.T) {
	data := randomBytes(3*mib + 9)
	put := func(f *uploadFixture, u uploadView, size int) uploadView {
		end := min(int(u.Offset)+size, len(data))
		return f.do(f.ws, "PUT", fmt.Sprintf("/%s/chunk?offset=%d", u.ID, u.Offset), data[u.Offset:end])
	}
	for name, tc := range map[string]struct{ first, kept int }{
		"stored whole":     {3 * mib, 3 * mib},
		"stored in part":   {3 * mib, 3 * mib / 2},
		"last in part":     {len(data), 5 * mib / 2},
		"last, whole file": {len(data), len(data)},
	} {
		t.Run(name, func(t *testing.T) {
			f := setupUploads(t)
			u := f.start(uuid.New(), "file.bin", len(data))
			f.google.keep = func(int) int { f.google.keep = nil; return tc.kept }
			f.google.fault = once("send", -1, "", true)
			if u = put(f, u, tc.first); u.status != 502 || u.Offset != 0 {
				t.Fatalf("%+v", u)
			}
			for range 20 {
				if u.State != "uploading" {
					break
				}
				u = put(f, u, mib)
			}
			f.check(u, "completed", "", f.editor, 1, "started,completed")
			if !bytes.Equal(f.google.files[*u.File].data, data) {
				t.Fatal("wrong bytes")
			}
		})
	}
}
