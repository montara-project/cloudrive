package handlers

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func TestUploadLinkTypes(t *testing.T) {
	for _, tc := range []struct {
		types, name, kind string
		want              bool
	}{
		{"", "a.exe", "x/y", true},
		{".pdf", "A.PDF", "application/octet-stream", true},
		{".pdf", "a.pdf.exe", "application/pdf", false},
		{".pdf,image/*", "a.png", "image/png", true},
		{"image/*", "a.html", "image/png", false}, // the name contradicts the claim
		{"image/*", "a.png", "text/plain", false},
		{"image/png", "photo", "image/png", true},
		{"image/png", "a.jpg", "image/jpeg", false},
	} {
		l := uploadLink{}
		if tc.types != "" {
			l.AllowedTypes = strings.Split(tc.types, ",")
		}
		if l.accepts(tc.name, tc.kind) != tc.want {
			t.Errorf("%+v", tc)
		}
	}
	for value, want := range map[string]bool{".pdf": true, ".tar.gz": true, "image/*": true, "text/plain": true, "pdf": false, "*/*": false, "": false, ".": false, "image/": false} {
		if uploadLinkType.MatchString(value) != want {
			t.Error(value)
		}
	}
}

type dropFixture struct {
	*uploadFixture
	token string
}

func (f *dropFixture) raw(method, path string, body []byte) (int, string) {
	req := httptest.NewRequest(method, "/drop"+path, bytes.NewReader(body))
	req.Header.Set("Authorization", "Share "+f.token)
	res, err := f.api.Test(req, fiber.TestConfig{Timeout: 40 * time.Second})
	if err != nil {
		f.t.Error(err)
		return 0, ""
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	for _, secret := range []string{"root1", "Shared", "owner", "editor", "account", "file_id", "folder", "a.txt", "private", "session"} {
		if strings.Contains(string(raw), secret) {
			f.t.Errorf("%s %s reveals %q: %s", method, path, secret, raw)
		}
	}
	return res.StatusCode, string(raw)
}

func (f *dropFixture) drop(method, path string, body []byte) uploadView {
	status, raw := f.raw(method, path, body)
	var out struct {
		Code string
		Data uploadView
	}
	_ = json.Unmarshal([]byte(raw), &out)
	out.Data.code, out.Data.status = out.Code, status
	return out.Data
}

func (f *dropFixture) begin(key uuid.UUID, name string, size int) uploadView {
	body, _ := json.Marshal(map[string]any{"idempotency_key": key, "name": name, "size": size, "mime_type": "text/plain", "folder_id": "outside"})
	return f.drop("POST", "/uploads", body)
}

func (f *dropFixture) finish(u uploadView, data []byte) uploadView {
	for range 10 {
		if u.State != "uploading" {
			break
		}
		u = f.drop("PUT", fmt.Sprintf("/uploads/%s/chunk?offset=%d", u.ID, u.Offset), data[u.Offset:min(u.Offset+mib, int64(len(data)))])
	}
	return u
}

func TestUploadLink(t *testing.T) {
	f := &dropFixture{uploadFixture: setupUploads(t)}
	h := newUploadLinks(&poolUploads{db: f.db, box: f.app.Repositories.StorageAccount.Box, gate: poolGate{f.h}})
	f.api.Post("/:wsId/pools/:poolId/upload-links", h.Create)
	f.api.Get("/:wsId/pools/:poolId/upload-links", h.List)
	f.api.Delete("/:wsId/pools/:poolId/upload-links/:linkId", h.Revoke)
	f.api.Use("/drop", MaskPublicLink)
	f.api.Get("/drop", h.Open, h.Info)
	f.api.Post("/drop/uploads", h.Open, h.Start)
	f.api.Get("/drop/uploads/:uploadId", h.Open, h.Status)
	f.api.Put("/drop/uploads/:uploadId/chunk", h.Open, h.Chunk)
	f.api.Post("/drop/uploads/:uploadId/cancel", h.Open, h.Cancel)

	manage := "/" + f.pool.String() + "/upload-links"
	link := func(change fiber.Map, status int) uploadLink {
		t.Helper()
		body := fiber.Map{"folder_id": "sub", "name": "Client files", "days": 7, "max_files": 2, "max_file_size": 2 * mib, "allowed_types": []string{".TXT"}}
		for k, v := range change {
			body[k] = v
		}
		var out struct {
			Token string
			Link  uploadLink
		}
		if f.call("POST", manage, body, status, &out); status == 201 {
			f.token = out.Token
		}
		return out.Link
	}
	for _, bad := range []fiber.Map{{"days": 2}, {"name": " "}, {"max_files": 0}, {"max_files": 1001}, {"max_file_size": 0}, {"allowed_types": []string{"pdf"}}, {"folder_id": ""}} {
		link(bad, 400)
	}
	link(fiber.Map{"folder_id": "outside"}, 404)
	first := link(nil, 201)

	if status, raw := f.raw("GET", "", nil); status != 200 || !strings.Contains(raw, "Client files") || !strings.Contains(raw, `"remaining_files":2`) {
		t.Fatal(status, raw)
	}
	for want, u := range map[string]uploadView{
		"file_too_large": f.begin(uuid.New(), "big.txt", 2*mib+1), "type_not_allowed": f.begin(uuid.New(), "a.exe", 1), "invalid_request": f.begin(uuid.New(), "../a.txt", 1)} {
		if u.code != want {
			t.Fatal(want, u)
		}
	}

	// The client cannot choose the folder, and a taken name stays private.
	data := randomBytes(mib + 5)
	f.google.files["taken"] = &uploadFile{id: "taken", name: "note.txt"}
	key := uuid.New()
	one := f.finish(f.begin(key, "note.txt", len(data)), data)
	if one.State != "completed" || len(f.google.files) != 2 {
		t.Fatal(one, f.google.log)
	}
	for id, file := range f.google.files {
		if id != "taken" && (file.parent != "sub" || !strings.HasPrefix(file.name, "note (") || !bytes.Equal(file.data, data)) {
			t.Fatal(file.parent, file.name)
		}
	}
	if again := f.begin(key, "note.txt", len(data)); again.ID != one.ID || again.State != "completed" {
		t.Fatal("repeated request started another upload", again)
	}

	// Another upload of the same administrator is out of reach.
	own := f.start(uuid.New(), "own.txt", 5)
	if u := f.drop("GET", "/uploads/"+own.ID.String(), nil); u.status != 404 {
		t.Fatal(u)
	}
	if u := f.drop("POST", "/uploads/"+own.ID.String()+"/cancel", nil); u.status != 404 {
		t.Fatal(u)
	}

	// One slot is left for five parallel visitors.
	var open atomic.Pointer[uploadView]
	var started, full atomic.Int32
	var wg sync.WaitGroup
	for i := range 5 {
		wg.Go(func() {
			switch u := f.begin(uuid.New(), fmt.Sprintf("p%d.txt", i), 5); u.status {
			case 201:
				started.Add(1)
				open.Store(&u)
			case 410:
				full.Add(1)
			}
		})
	}
	wg.Wait()
	if started.Load() != 1 || full.Load() != 4 {
		t.Fatal("slots", started.Load(), full.Load())
	}
	// Canceling gives the slot back.
	if u := f.drop("POST", "/uploads/"+open.Load().ID.String()+"/cancel", nil); u.State != "canceled" {
		t.Fatal(u)
	}
	last := f.begin(uuid.New(), "last.txt", 5)
	if last.State != "uploading" {
		t.Fatal(last)
	}
	if list := f.call("GET", manage, nil, 200, nil); !strings.Contains(list, `"file_count":2`) || strings.Contains(list, "token") {
		t.Fatal(list)
	}

	for name, sql := range map[string][2]string{
		"expired": {"UPDATE upload_links SET created_at=now()-interval '9 days',expires_at=now()-interval '1 second'", "UPDATE upload_links SET created_at=now(),expires_at=now()+interval '1 day'"},
		"demoted": {"UPDATE organization_members SET role='member'", "UPDATE organization_members SET role='admin'"},
	} {
		f.exec(sql[0])
		if status, _ := f.raw("GET", "", nil); status != 404 {
			t.Fatal(name, status)
		}
		f.exec(sql[1])
	}
	// Revoking stops an upload that is already running.
	f.call("DELETE", manage+"/"+first.ID.String(), nil, 204, nil)
	if u := f.drop("PUT", "/uploads/"+last.ID.String()+"/chunk?offset=0", data[:5]); u.status != 404 {
		t.Fatal(u)
	}
	f.token = strings.Repeat("f", 64)
	if status, _ := f.raw("GET", "", nil); status != 404 {
		t.Fatal(status)
	}
}
