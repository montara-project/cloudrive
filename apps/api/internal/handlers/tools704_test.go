package handlers

import (
	"context"
	"crypto/md5"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/repositories"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"golang.org/x/oauth2"
)

type transport704 struct{ googleDownloadTransport }

func (tr *transport704) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.Path == "/drive/v3/files/custom" {
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"id":"custom","mimeType":"application/vnd.google-apps.folder","trashed":false,"capabilities":{"canListChildren":true}}`))}, nil
	}
	return tr.googleDownloadTransport.RoundTrip(r)
}

func TestTools704Permissions(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := db.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	uid, org, ws, account := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	exec(`CREATE TABLE workspaces(id TEXT,organization_id TEXT,name TEXT,slug TEXT,description TEXT,created_by TEXT,deleted_at TIMESTAMP,created_at TIMESTAMP,updated_at TIMESTAMP);
 CREATE TABLE organization_members(id TEXT,organization_id TEXT,user_id TEXT,role TEXT,created_at TIMESTAMP,updated_at TIMESTAMP);
 CREATE TABLE providers(id TEXT,slug TEXT,protocol TEXT,is_active BOOLEAN,deleted_at TIMESTAMP);
 CREATE TABLE storage_accounts(id TEXT,workspace_id TEXT,provider_id TEXT,status TEXT,deleted_at TIMESTAMP,display_name TEXT,account_email TEXT,settings TEXT);
 INSERT INTO providers VALUES ('g','google_drive','oauth2_cloud',TRUE,NULL);`)
	exec("INSERT INTO workspaces VALUES(?,?,'test','test',NULL,?,NULL,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", ws, org, uid)
	exec("INSERT INTO organization_members VALUES(?,?,?,'member',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", uuid.New(), org, uid)
	exec(`INSERT INTO storage_accounts VALUES(?,?,'g','active',NULL,'test',NULL,'{"root_folder_id":"custom"}')`, account, ws)
	application := &app.Application{DB: db}
	application.Repositories = repositories.New(application.Config.App, db, nil)
	application.Connectors = &connectors.Registry{Version: application.AccountsVersion, GoogleClientID: "test", GoogleClientSecret: "test", Credentials: func(context.Context, uuid.UUID) ([]byte, error) {
		return []byte(`{"access_token":"test","refresh_token":"test"}`), nil
	}}
	api := fiber.New(fiber.Config{ErrorHandler: func(c fiber.Ctx, err error) error { status, _ := apperr.From(err); return c.SendStatus(status) }})
	client := &http.Client{Transport: &transport704{}}
	api.Use(func(c fiber.Ctx) error {
		lib.ContextSetUID(c, uid)
		c.SetContext(context.WithValue(c.Context(), oauth2.HTTPClient, client))
		return c.Next()
	})
	h := s3GatewayHandler{app: application}
	api.Get("/:wsId/:accountId/item", h.Tools704("item"))
	api.Post("/:wsId/:accountId/restore", h.Tools704("restore"))
	check := func(op string, status int) {
		t.Helper()
		method := "GET"
		if op == "restore" {
			method = "POST"
		}
		req := httptest.NewRequest(method, "/"+ws.String()+"/"+account.String()+"/"+op, strings.NewReader(`{"id":"inside"}`))
		req.Header.Set("Content-Type", "application/json")
		res, err := api.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode != status {
			t.Fatalf("%s got %d want %d", op, res.StatusCode, status)
		}
	}
	check("item?id=inside", 200)
	check("item?id=external", 403)
	check("restore", 403)
	exec("UPDATE organization_members SET role='admin'")
	check("restore", 409)
	api.Get("/:wsId/:accountId/status", h.Tools704("status"))
	api.Post("/:wsId/:accountId/cancel", h.Tools704("cancel"))
	other := uuid.New()
	exec("INSERT INTO workspaces VALUES(?,?,'other','other',NULL,?,NULL,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", other, org, uid)
	for _, mode := range []string{"done", "unrelated", "canceled", "root", "inactive", "demoted"} {
		t.Run(mode, func(t *testing.T) {
			want := "failed"
			switch mode {
			case "done", "unrelated":
				want = "done"
			case "canceled":
				want = "canceled"
			}
			mock := newJobTransport704()
			client.Transport = mock
			call := func(method, op string) progress704 {
				t.Helper()
				req := httptest.NewRequest(method, "/"+ws.String()+"/"+account.String()+"/"+op, strings.NewReader(`{"id":"blob","copy":true,"parent":"custom","head":"2","revision":"1","confirm":"test"}`))
				req.Header.Set("Content-Type", "application/json")
				res, err := api.Test(req)
				if err != nil {
					t.Fatal(err)
				}
				defer res.Body.Close()
				var body struct{ Data progress704 }
				if res.StatusCode != 200 || json.NewDecoder(res.Body).Decode(&body) != nil {
					t.Fatal(op, res.StatusCode)
				}
				return body.Data
			}
			start := call("POST", "restore")
			if start.State != "queued" {
				t.Fatal(start)
			}
			select {
			case <-mock.ready:
			case <-time.After(5 * time.Second):
				t.Fatal(call("GET", "status?job="+start.Job))
			}
			if mode == "canceled" {
				call("POST", "cancel?job="+start.Job)
			}
			for _, op := range []string{"status", "cancel"} {
				method := "GET"
				if op == "cancel" {
					method = "POST"
				}
				req := httptest.NewRequest(method, "/"+other.String()+"/"+account.String()+"/"+op+"?job="+start.Job, nil)
				res, e := api.Test(req)
				if e != nil {
					t.Fatal(e)
				}
				res.Body.Close()
				if res.StatusCode != 404 {
					t.Fatal(op, res.StatusCode)
				}
			}
			switch mode {
			case "demoted":
				exec("UPDATE organization_members SET role='member'")
			case "unrelated":
				application.AccountsChanged()
			case "root":
				exec(`UPDATE storage_accounts SET settings='{"root_folder_id":"other"}'`)
				defer exec(`UPDATE storage_accounts SET settings='{"root_folder_id":"custom"}'`)
			case "inactive":
				exec("UPDATE storage_accounts SET status='inactive'")
				defer exec("UPDATE storage_accounts SET status='active'")
			}
			close(mock.resume)
			if mode == "demoted" {
				check("status?job="+start.Job, 403)
				select {
				case <-mock.aborted:
				case <-time.After(5 * time.Second):
					t.Fatal("missing abort")
				}
				exec("UPDATE organization_members SET role='admin'")
			}
			deadline := time.Now().Add(5 * time.Second)
			for {
				p := call("GET", "status?job="+start.Job)
				if p.State == want {
					if (want == "done") != mock.committed {
						t.Fatal(p)
					}
					break
				}
				if time.Now().After(deadline) {
					t.Fatal(mode, p)
				}
				time.Sleep(10 * time.Millisecond)
			}
		})
	}

	exec("UPDATE storage_accounts SET status='inactive'")
	check("item?id=inside", 404)
	exec("UPDATE storage_accounts SET status='active', workspace_id=?", uuid.New())
	check("item?id=inside", 404)
	exec("DELETE FROM organization_members")
	check("item?id=inside", 403)
}

type zero704 struct{}

func (zero704) Read(p []byte) (int, error) { clear(p); return len(p), nil }

const jobSize704 = 40 << 20

type jobTransport704 struct {
	ready, resume, aborted chan struct{}
	checksum               string
	offset                 int64
	committed              bool
}

func newJobTransport704() *jobTransport704 {
	digest := md5.New()
	io.CopyN(digest, zero704{}, jobSize704)
	return &jobTransport704{ready: make(chan struct{}), resume: make(chan struct{}), aborted: make(chan struct{}), checksum: fmt.Sprintf("%x", digest.Sum(nil))}
}
func (m *jobTransport704) RoundTrip(r *http.Request) (*http.Response, error) {
	res := &http.Response{StatusCode: 200, Header: http.Header{}}
	body := ""
	switch r.URL.Path {
	case "/drive/v3/files/custom":
		body = `{"id":"custom","mimeType":"application/vnd.google-apps.folder","trashed":false,"capabilities":{"canListChildren":true,"canAddChildren":true}}`
	case "/drive/v3/files/blob":
		body = `{"id":"blob","parents":["custom"],"name":"test","headRevisionId":"2","mimeType":"text/plain","trashed":false,"capabilities":{"canReadRevisions":true,"canDownload":true,"canCopy":true}}`
	case "/drive/v3/files/blob/revisions/1":
		if r.URL.Query().Get("alt") == "media" {
			res.Body = io.NopCloser(io.LimitReader(zero704{}, jobSize704))
			return res, nil
		}
		body = fmt.Sprintf(`{"id":"1","keepForever":true,"mimeType":"text/plain","size":"%d","md5Checksum":"%s"}`, jobSize704, m.checksum)
	case "/upload/drive/v3/files":
		switch r.Method {
		case "POST":
			res.Header.Set("Location", "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=mock")
		case "DELETE":
			close(m.aborted)
		case "PUT":
			n, _ := io.Copy(io.Discard, r.Body)
			m.offset += n
			if m.offset < jobSize704 {
				if m.offset == 32<<20 {
					close(m.ready)
					<-m.resume
				}
				res.StatusCode = 308
				res.Header.Set("Range", fmt.Sprintf("bytes=0-%d", m.offset-1))
			} else {
				m.committed = true
				body = fmt.Sprintf(`{"id":"new","parents":["custom"],"size":"%d","headRevisionId":"1","md5Checksum":"%s"}`, jobSize704, m.checksum)
			}
		}
	default:
		return nil, fmt.Errorf("unexpected route")
	}
	res.Body = io.NopCloser(strings.NewReader(body))
	return res, nil
}
