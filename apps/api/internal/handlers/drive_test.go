package handlers

import (
	"bufio"
	"context"
	"database/sql"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/middlewares"
	"cloudrive/api/internal/repositories"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type streamEditor struct{ t *testing.T }

func (e streamEditor) Drive(_ context.Context, op connectors.DriveOperation) (io.ReadCloser, connectors.Object, error) {
	if op.Key != "dir/file" {
		e.t.Fatal(op.Key)
	}
	if op.Action == "upload" {
		n, err := io.Copy(io.Discard, op.Body)
		if err != nil || n != op.Size || n != 3<<20 {
			e.t.Fatal(n, err)
		}
		return nil, connectors.Object{}, nil
	}
	return io.NopCloser(strings.NewReader("abc")), connectors.Object{Key: op.Key, Size: 3}, nil
}

func TestDriveStreaming(t *testing.T) {
	app := fiber.New(fiber.Config{BodyLimit: 2 << 20, StreamRequestBody: true})
	app.Put("/", func(c fiber.Ctx) error { return executeDrive(c, streamEditor{t}, "upload") })
	app.Get("/", func(c fiber.Ctx) error { return executeDrive(c, streamEditor{t}, "download") })
	for _, method := range []string{"GET", "PUT"} {
		data := ""
		if method == "PUT" {
			data = strings.Repeat("x", 3<<20)
		}
		req := httptest.NewRequest(method, "/?key=dir%2Ffile", strings.NewReader(data))
		res, err := app.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		if method == "PUT" && res.StatusCode != 204 || method == "GET" && (string(b) != "abc" || !strings.Contains(res.Header.Get("Content-Disposition"), "attachment")) {
			t.Fatal(res.StatusCode, string(b))
		}
	}
}

func TestDriveAuth(t *testing.T) {
	for _, action := range []string{"download", "upload", "folder", "rename", "move", "trash", "delete"} {
		app := fiber.New(fiber.Config{ErrorHandler: func(c fiber.Ctx, err error) error { status, _ := apperr.From(err); return c.SendStatus(status) }})
		app.Post("/", (&s3GatewayHandler{}).DriveAction(action))
		res, err := app.Test(httptest.NewRequest("POST", "/", nil))
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != 401 {
			t.Fatal(action, res.StatusCode)
		}
	}
}

func TestDrivePaths(t *testing.T) {
	for _, key := range []string{"", "/", "a//b", "../x", "a/..", "a/./b", "a\\b", "a\nb", "a/"} {
		if validDrivePath(key) {
			t.Error(key)
		}
	}
}

func TestDriveLimit(t *testing.T) {
	app := fiber.New()
	app.Put("/", func(c fiber.Ctx) error {
		c.Request().Header.SetContentLength(maxDriveUpload + 1)
		return executeDrive(c, nil, "upload")
	})
	res, err := app.Test(httptest.NewRequest("PUT", "/?key=a", nil))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != 413 {
		t.Fatal(res.StatusCode)
	}
}

func TestDriveMemberAccess(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	uid, org, ws := uuid.New(), uuid.New(), uuid.New()
	_, err = db.Exec(`CREATE TABLE workspaces(id TEXT,organization_id TEXT,name TEXT,slug TEXT,description TEXT,created_by TEXT,deleted_at TIMESTAMP,created_at TIMESTAMP,updated_at TIMESTAMP);
 CREATE TABLE organization_members(id TEXT,organization_id TEXT,user_id TEXT,role TEXT,created_at TIMESTAMP,updated_at TIMESTAMP);`)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("INSERT INTO workspaces VALUES(?,?,'test','test',NULL,?,NULL,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", ws, org, uid); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("INSERT INTO organization_members VALUES(?,?,?,'member',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", uuid.New(), org, uid); err != nil {
		t.Fatal(err)
	}
	application := &app.Application{DB: db}
	application.Repositories = repositories.New(application.Config.App, db, nil)
	h := s3GatewayHandler{app: application}
	account := uuid.New()
	t.Run("foreign workspace", func(t *testing.T) {
		_, err := db.Exec(`CREATE TABLE providers(id TEXT,slug TEXT,protocol TEXT,is_active BOOLEAN,deleted_at TIMESTAMP);
  CREATE TABLE storage_accounts(id TEXT,workspace_id TEXT,provider_id TEXT,display_name TEXT,account_email TEXT,settings TEXT,status TEXT,deleted_at TIMESTAMP);
  INSERT INTO providers VALUES('p','google_drive','oauth',TRUE,NULL);`)
		if err != nil {
			t.Fatal(err)
		}
		foreign := uuid.New()
		if _, err = db.Exec("INSERT INTO storage_accounts VALUES(?,?,'p','fixture','','{}','active',NULL)", account, foreign); err != nil {
			t.Fatal(err)
		}
		if rows, err := application.Repositories.StorageAccount.DriveAccounts(t.Context(), foreign, &account); err != nil || len(rows) != 1 {
			t.Fatal(err, len(rows))
		}
		if _, err = h.driveEditor(t.Context(), ws, account); err != apperr.ErrNotFound {
			t.Fatal(err)
		}
	})
	for _, action := range []string{"download", "preview", "upload", "folder", "rename", "move", "trash", "delete", "star"} {
		t.Run(action, func(t *testing.T) {
			api := fiber.New(fiber.Config{ErrorHandler: func(c fiber.Ctx, err error) error { status, _ := apperr.From(err); return c.SendStatus(status) }})
			api.Use(func(c fiber.Ctx) error { lib.ContextSetUID(c, uid); return c.Next() })
			op, want, query := action, 403, ""
			if action == "preview" {
				op = "download"
				query = "&preview=true"
			}
			if op == "download" {
				want = 200
			}
			handler := h.driveAction(op, func(_ context.Context, w, a uuid.UUID) (connectors.DriveEditor, error) {
				if w != ws || a != account || want != 200 {
					t.Fatal("unexpected account access")
				}
				return &previewEditor{obj: connectors.Object{Key: "a.pdf", Size: 8}, data: "%PDF-1.4"}, nil
			})
			if action == "star" {
				handler = h.DriveStar
			}
			api.Get("/:wsId/:accountId", handler)
			res, err := api.Test(httptest.NewRequest("GET", "/"+ws.String()+"/"+account.String()+"?key=a.pdf"+query, nil))
			if err != nil {
				t.Fatal(err)
			}
			defer res.Body.Close()
			data, _ := io.ReadAll(res.Body)
			if res.StatusCode != want || want == 200 && string(data) != "%PDF-1.4" {
				t.Fatal(res.StatusCode, string(data))
			}
		})
	}
}

type slowEditor struct{}

func (slowEditor) Drive(_ context.Context, op connectors.DriveOperation) (io.ReadCloser, connectors.Object, error) {
	if op.Action == "upload" {
		n, err := io.Copy(io.Discard, op.Body)
		if err == nil && n != op.Size {
			err = io.ErrUnexpectedEOF
		}
		return nil, connectors.Object{}, err
	}
	return io.NopCloser(strings.NewReader(strings.Repeat("x", 1<<20))), connectors.Object{Key: op.Key, Size: 1 << 20}, nil
}

func TestDriveIdleDeadlines(t *testing.T) {
	for _, action := range []string{"upload", "download"} {
		for _, stall := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s/stall=%t", action, stall), func(t *testing.T) {
				synctest.Test(t, func(t *testing.T) {
					api := fiber.New(fiber.Config{StreamRequestBody: true, ReadTimeout: 20 * time.Second, WriteTimeout: 3 * time.Minute})
					api.All("/", func(c fiber.Ctx) error { return executeDrive(c, slowEditor{}, action) })
					api.Handler()
					api.Server().NoDefaultDate = true
					server, client := net.Pipe()
					defer client.Close()
					done := make(chan struct{})
					go func() { defer close(done); _ = api.Server().ServeConn(server) }()
					start := time.Now()
					if action == "upload" {
						fmt.Fprint(client, "PUT /?key=x HTTP/1.1\r\nHost: test\r\nContent-Length: 1048576\r\nConnection: close\r\n\r\n")
						for i := 0; i < 32; i++ {
							if _, err := io.WriteString(client, strings.Repeat("x", 32768)); err != nil {
								t.Fatal(err)
							}
							if stall {
								break
							}
							time.Sleep(10 * time.Second)
						}
					} else {
						fmt.Fprint(client, "GET /?key=x HTTP/1.1\r\nHost: test\r\nConnection: close\r\n\r\n")
					}
					if stall {
						time.Sleep(70 * time.Second)
						synctest.Wait()
						if action == "download" {
							select {
							case <-done:
								return
							default:
								t.Fatal("stalled download still open")
							}
						}
					}
					resp, err := http.ReadResponse(bufio.NewReader(client), nil)
					if err != nil {
						t.Fatal(err)
					}
					defer resp.Body.Close()
					if action == "upload" {
						if (resp.StatusCode == 204) == stall {
							t.Fatal(resp.StatusCode)
						}
					} else {
						for i := 0; i < 32; i++ {
							if _, err := io.CopyN(io.Discard, resp.Body, 32768); err != nil {
								t.Fatal(err)
							}
							time.Sleep(10 * time.Second)
						}
					}
					if !stall && time.Since(start) <= 3*time.Minute {
						t.Fatal("transfer too short")
					}
				})
			})
		}
	}
}

type rejectedB2Editor struct{}

func (rejectedB2Editor) Drive(context.Context, connectors.DriveOperation) (io.ReadCloser, connectors.Object, error) {
	return nil, connectors.Object{}, connectors.ErrB2Unconfirmed
}

func TestDriveEarlyB2Failure(t *testing.T) {
	api := fiber.New(fiber.Config{StreamRequestBody: true, BodyLimit: 2 << 20, ErrorHandler: middlewares.ErrorHandler(slog.New(slog.NewTextHandler(io.Discard, nil)))})
	api.Put("/", func(c fiber.Ctx) error { return executeDrive(c, rejectedB2Editor{}, "upload") })
	api.Handler()
	server, client := net.Pipe()
	defer client.Close()
	client.SetDeadline(time.Now().Add(5 * time.Second))
	go api.Server().ServeConn(server)
	// With synchronous writes a premature response would stall both ends.
	for _, size := range []int{3379, 3 << 20} {
		fmt.Fprintf(client, "PUT /?key=photo.jpg HTTP/1.1\r\nHost: test\r\nContent-Length: %d\r\n\r\n", size)
		if _, err := io.CopyN(client, zeros{}, int64(size)); err != nil {
			t.Fatal(err)
		}
		resp, err := http.ReadResponse(bufio.NewReader(client), nil)
		if err != nil {
			t.Fatal(err)
		}
		body, err := io.ReadAll(resp.Body)
		resp.Body.Close()
		if err != nil || resp.StatusCode != 502 || string(body) != `{"message":"Backblaze B2 did not confirm the upload. Refresh the folder before retrying."}` {
			t.Fatal(resp.StatusCode, string(body), err)
		}
	}
}

func TestDriveBufferedUploadIdle(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		s := &driveStream{idle: time.Minute, cancel: cancel, deadline: func(time.Time) error { return nil }}
		s.timer = time.AfterFunc(s.idle, cancel)
		defer s.Close()
		// The client has already sent the entire part. Progress now comes only
		// from the provider transport reading the buffered bytes.
		for range 3 {
			time.Sleep(45 * time.Second)
			s.refresh()
			if ctx.Err() != nil {
				t.Fatal("active transfer was canceled")
			}
		}
		time.Sleep(61 * time.Second)
		synctest.Wait()
		if ctx.Err() == nil {
			t.Fatal("stalled transfer remained active")
		}
	})
}
