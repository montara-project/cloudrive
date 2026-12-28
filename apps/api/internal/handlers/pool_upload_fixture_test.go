package handlers

import (
	"bytes"
	"context"
	"crypto/md5"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// uploadGoogle fakes the Drive upload API behind the real connector. A file
// appears only when a session has received its last byte.
type uploadGoogle struct {
	mu       sync.Mutex
	next     int
	sessions map[string]*uploadSession
	files    map[string]*uploadFile
	// fault can answer a call itself. With after set, Google first does the
	// work and only the response is lost.
	fault func(step, user string) (status int, reason string, after bool)
	// keep limits how much of one chunk Google stores.
	keep func(n int) int
	log  []string
}
type uploadSession struct {
	user string
	file uploadFile
	size int
}
type uploadFile struct {
	id, name, parent, owner string
	data                    []byte
	md5                     string
}

func (g *uploadGoogle) RoundTrip(r *http.Request) (*http.Response, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	user, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	q := r.URL.Query()
	session := q.Get("upload_id")
	step := ""
	switch {
	case r.URL.Host != "www.googleapis.com":
	case r.Method == "GET" && r.URL.Path == "/drive/v3/files/generateIds":
		step = "id"
	case r.Method == "GET" && r.URL.Path == "/drive/v3/files":
		step = "name"
	case r.Method == "GET" && strings.HasPrefix(r.URL.Path, "/drive/v3/files/"):
		step = "file"
	case r.Method == "POST" && r.URL.Path == "/upload/drive/v3/files" && q.Get("uploadType") == "resumable":
		step = "start"
	case r.Method == "PUT" && session != "" && strings.HasPrefix(r.Header.Get("Content-Range"), "bytes */"):
		step = "status"
	case r.Method == "PUT" && session != "":
		step = "send"
	case r.Method == "DELETE" && session != "":
		step = "stop"
	}
	if step == "" {
		return nil, fmt.Errorf("unexpected Google call %s %s", r.Method, r.URL.Path)
	}
	g.log = append(g.log, user+":"+step)
	status, reason, after := 0, "", false
	if g.fault != nil {
		status, reason, after = g.fault(step, user)
	}
	var out *http.Response
	if status == 0 || after {
		out = g.serve(step, user, session, r)
	}
	if status < 0 {
		return nil, io.ErrUnexpectedEOF
	}
	if status > 0 {
		return watchResponse(status, `{"error":{"errors":[{"reason":"`+reason+`"}]}}`), nil
	}
	return out, nil
}

func (g *uploadGoogle) serve(step, user, session string, r *http.Request) *http.Response {
	g.next++
	s := g.sessions[session]
	switch step {
	case "id":
		return watchResponse(200, fmt.Sprintf(`{"ids":["new-%d"]}`, g.next))
	case "name":
		for _, f := range g.files {
			if strings.Contains(r.URL.Query().Get("q"), "'"+f.name+"'") {
				return watchResponse(200, `{"files":[{"id":"x"}]}`)
			}
		}
		return watchResponse(200, `{"files":[]}`)
	case "file":
		f := g.files[strings.TrimPrefix(r.URL.Path, "/drive/v3/files/")]
		if f == nil {
			return watchResponse(404, "")
		}
		raw, _ := json.Marshal(map[string]any{"id": f.id, "name": f.name, "size": strconv.Itoa(len(f.data)), "md5Checksum": f.md5,
			"parents": []string{f.parent}, "ownedByMe": f.owner == user, "owners": []any{map[string]string{"permissionId": f.owner}}})
		return watchResponse(200, string(raw))
	case "start":
		var meta struct {
			ID, Name string
			Parents  []string
		}
		_ = json.NewDecoder(r.Body).Decode(&meta)
		id := fmt.Sprintf("secret-session-%d", g.next)
		size, _ := strconv.Atoi(r.Header.Get("X-Upload-Content-Length"))
		g.sessions[id] = &uploadSession{user: user, size: size, file: uploadFile{id: meta.ID, name: meta.Name, parent: meta.Parents[0], owner: user}}
		res := watchResponse(200, "")
		res.Header = http.Header{"Location": {"https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=" + id}}
		return res
	case "stop":
		delete(g.sessions, session)
		return watchResponse(499, "")
	}
	if s == nil || s.user != user {
		return watchResponse(404, "")
	}
	body, _ := io.ReadAll(r.Body)
	if step == "send" {
		var from, to, total int
		fmt.Sscanf(r.Header.Get("Content-Range"), "bytes %d-%d/%d", &from, &to, &total)
		if from != len(s.file.data) || to-from+1 != len(body) || total != s.size {
			return watchResponse(400, "")
		}
		if g.keep != nil {
			body = body[:g.keep(len(body))]
		}
		s.file.data = append(s.file.data, body...)
	}
	if len(s.file.data) == s.size {
		if g.files[s.file.id] == nil {
			sum := md5.Sum(s.file.data)
			f := s.file
			f.md5 = hex.EncodeToString(sum[:])
			g.files[f.id] = &f
		}
		return watchResponse(200, `{"id":"`+s.file.id+`"}`)
	}
	res := watchResponse(308, "")
	res.Header = http.Header{}
	if n := len(s.file.data); n > 0 {
		res.Header.Set("Range", fmt.Sprintf("bytes=0-%d", n-1))
	}
	return res
}

type uploadFixture struct {
	*poolFixture
	google *uploadGoogle
	pool   uuid.UUID
}

type uploadView struct {
	ID        uuid.UUID
	State     string
	Reason    string
	Offset    int64
	Account   *uuid.UUID `json:"account_id"`
	Failovers int
	File      *string `json:"file_id"`
	code      string
	status    int
}

const mib = 1 << 20

func setupUploads(t *testing.T) *uploadFixture {
	f := &uploadFixture{poolFixture: setupPools(t), google: &uploadGoogle{sessions: map[string]*uploadSession{}, files: map[string]*uploadFile{}}}
	f.drive.users[f.owner].q, f.drive.users[f.editor].q = known(100*mib, 40*mib), known(200*mib, 90*mib)
	old := http.DefaultTransport
	http.DefaultTransport = f.google
	t.Cleanup(func() { http.DefaultTransport = old })
	registry := &connectors.Registry{GoogleClientID: "id", GoogleClientSecret: "secret", Credentials: func(_ context.Context, id uuid.UUID) ([]byte, error) {
		return json.Marshal(map[string]string{"access_token": f.drive.users[id].id, "refresh_token": "r"})
	}}
	reads := f.h.source
	f.h.source = func(ctx context.Context, a accountWithProvider) (connectors.GooglePoolSource, error) {
		read, err := reads(ctx, a)
		if err != nil {
			return nil, err
		}
		conn, err := registry.For(ctx, connectors.AccountInput{ID: a.ID, Settings: a.Settings}, "oauth2_cloud", "google_drive")
		if err != nil {
			return nil, err
		}
		return struct {
			connectors.GooglePoolSource
			connectors.PoolUploadSource
		}{read, conn.(connectors.PoolUploadSource)}, nil
	}
	h := &poolUploads{db: f.db, box: f.app.Repositories.StorageAccount.Box, gate: poolGate{f.h}}
	const p = "/:wsId/pools/:poolId/uploads"
	f.api.Post(p, h.Create)
	f.api.Get(p+"/:uploadId", h.Get)
	f.api.Put(p+"/:uploadId/chunk", h.Chunk)
	f.api.Post(p+"/:uploadId/cancel", h.Cancel)
	// These accounts are far smaller than the default reserve.
	f.exec("INSERT INTO storage_capacity_accounts(account_id,reserve_bytes) SELECT id,0 FROM storage_accounts WHERE workspace_id=$1", f.ws)
	f.pool = f.create(f.editor).ID
	return f
}

func (f *uploadFixture) do(ws uuid.UUID, method, path string, body []byte) uploadView {
	f.t.Helper()
	req := httptest.NewRequest(method, "/"+ws.String()+"/pools/"+f.pool.String()+"/uploads"+path, bytes.NewReader(body))
	res, err := f.api.Test(req, fiber.TestConfig{Timeout: 40 * time.Second})
	if err != nil {
		f.t.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if bytes.Contains(raw, []byte("secret-session")) {
		f.t.Fatalf("session leaked: %s", raw)
	}
	var out struct {
		Code string
		Data uploadView
	}
	_ = json.Unmarshal(raw, &out)
	out.Data.code, out.Data.status = out.Code, res.StatusCode
	return out.Data
}

func (f *uploadFixture) start(key uuid.UUID, name string, size int, folder ...string) uploadView {
	f.t.Helper()
	body, _ := json.Marshal(map[string]any{"idempotency_key": key, "name": name, "size": size, "mime_type": "text/plain", "folder_id": strings.Join(folder, "")})
	return f.do(f.ws, "POST", "", body)
}

func (f *uploadFixture) chunk(id uuid.UUID, data []byte, offset int64) uploadView {
	f.t.Helper()
	end := min(offset+mib, int64(len(data)))
	return f.do(f.ws, "PUT", fmt.Sprintf("/%s/chunk?offset=%d", id, offset), data[offset:end])
}

// send behaves like the browser: continue from the returned offset.
func (f *uploadFixture) send(u uploadView, data []byte) uploadView {
	f.t.Helper()
	for range 40 {
		if u.State != "uploading" {
			return u
		}
		u = f.chunk(u.ID, data, u.Offset)
	}
	f.t.Fatal("upload never finished", u)
	return u
}

func (f *uploadFixture) actions(id uuid.UUID) string {
	f.t.Helper()
	var s string
	if err := f.db.QueryRow(`SELECT coalesce(string_agg(replace(action,'upload_','')||CASE WHEN reason='' THEN '' ELSE ':'||reason END,',' ORDER BY id),'') FROM storage_pool_history WHERE upload_id=$1`, id).Scan(&s); err != nil {
		f.t.Fatal(err)
	}
	return s
}

func (f *uploadFixture) check(u uploadView, state, reason string, account uuid.UUID, files int, actions string) {
	f.t.Helper()
	got := f.actions(u.ID)
	if u.State != state || u.Reason != reason || u.Account == nil || *u.Account != account || len(f.google.files) != files || got != actions {
		f.t.Fatalf("got %+v account %v, %d files, history %s\ncalls %v", u, u.Account, len(f.google.files), got, f.google.log)
	}
}
