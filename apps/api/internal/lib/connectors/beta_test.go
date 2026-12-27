package connectors

import (
	"context"
	"errors"
	"fmt"
	"github.com/google/uuid"
	mega "github.com/t3rm1n4l/go-mega"
	"io"
	"net/http"
	"sync/atomic"
	"testing"
	"time"
)

func TestBetaLoginBackoff(t *testing.T) {
	var n atomic.Int32
	p := pcMock(t, func(w http.ResponseWriter, r *http.Request) { n.Add(1); fmt.Fprint(w, `{"result":2000}`) })
	p.auth = ""
	p.email = "test"
	p.password = "test"
	m := &megaConnector{login: func(*atomic.Bool) (*mega.Mega, error) { n.Add(1); return nil, ErrDenied }}
	for _, c := range []Connector{m, p} {
		r := Registry{cache: map[uuid.UUID]entry{uuid.Nil: {conn: c}}}
		n.Store(0)
		for range 4 {
			if _, err := c.ListObjects(t.Context(), "", "/", "", 1); !errors.Is(err, ErrDenied) {
				t.Fatal(err)
			}
		}
		if n.Load() != 1 || !r.NeedsAttention(uuid.Nil) {
			t.Fatal("login retried or attention missing")
		}
	}
}
func TestMegaCacheIdentity(t *testing.T) {
	v := int64(1)
	raw := `{"email":"test","password":"one"}`
	r := Registry{Version: func() int64 { return v }, Credentials: func(context.Context, uuid.UUID) ([]byte, error) { return []byte(raw), nil }}
	load := func() *megaConnector {
		c, e := r.For(t.Context(), AccountInput{}, "mega", "mega")
		if e != nil {
			t.Fatal(e)
		}
		return c.(*megaConnector)
	}
	m := load()
	v++
	if m != load() || m.closed.Load() {
		t.Fatal("recreated session")
	}
	raw = `{"email":"test","password":"two"}`
	v++
	next := load()
	if m == next || !m.closed.Load() {
		t.Fatal("stale session")
	}
	r.Forget(uuid.Nil)
	if !next.closed.Load() || len(r.cache) != 0 {
		t.Fatal("not evicted")
	}
}
func TestPCStreamTimeout(t *testing.T) {
	c := pcMock(t, func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(200)
		w.(http.Flusher).Flush()
		if r.URL.Path == "/stall" {
			<-r.Context().Done()
			return
		}
		for range 5 {
			time.Sleep(10 * time.Millisecond)
			fmt.Fprint(w, "a")
			w.(http.Flusher).Flush()
		}
	})
	c.client.Timeout = time.Millisecond
	for _, path := range []string{"/ok", "/stall"} {
		req, _ := http.NewRequestWithContext(t.Context(), "GET", "https://c1.pcloud.com"+path, nil)
		res, err := c.fetch(req, 200*time.Millisecond)
		if err != nil {
			t.Fatal(err)
		}
		b, err := io.ReadAll(res.Body)
		res.Body.Close()
		if path == "/ok" && (err != nil || len(b) != 5) || path == "/stall" && err == nil {
			t.Fatal(path, err)
		}
	}
}
func TestPCRecursiveBound(t *testing.T) {
	c := pcMock(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Length", fmt.Sprint(pcMaxResponse+1))
		w.WriteHeader(200)
	})
	if _, err := c.ListObjects(t.Context(), "", "", "", 1); err != ErrNotSupported {
		t.Fatal(err)
	}
	c = pcMock(t, func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `{"result":0,"metadata":{"folderid":0,"contents":[{"name":"a/b","fileid":1},{"name":"ok","fileid":2}]}}`)
	})
	p, err := c.ListObjects(t.Context(), "", "", "", 1)
	if err != nil || len(p.Objects) != 1 || p.Objects[0].Key != "ok" {
		t.Fatal(err)
	}
}

func TestBetaRootSettings(t *testing.T) {
	for _, p := range []string{"pcloud", "mega"} {
		if ValidRootSetting(p, []byte(`{"root_prefix":"../other"}`)) || !ValidRootSetting(p, []byte(`{"root_prefix":"team/docs"}`)) {
			t.Fatal(p)
		}
	}
}
