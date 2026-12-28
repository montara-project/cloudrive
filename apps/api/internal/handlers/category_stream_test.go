package handlers

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/middlewares"
	"github.com/Authula/authula"
	"github.com/Authula/authula/models"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func TestCategoryStream(t *testing.T) {
	var b bytes.Buffer
	reads := 0
	streamCategoryStatus(t.Context(), bufio.NewWriter(&b), time.Millisecond, false, func(context.Context) (dtos.Metadata, error) {
		reads++
		return dtos.Metadata{"indexing": reads < 3}, nil
	})
	if b.String() != "data: {\"indexing\":true}\n\n: keepalive\n\ndata: {\"indexing\":false}\n\n" {
		t.Fatal(b.String())
	}
	user := uuid.New()
	for range 4 {
		release := reserveCategoryStream(user)
		if release == nil {
			t.Fatal("early rejection")
		}
		defer release()
	}
	if reserveCategoryStream(user) != nil {
		t.Fatal("stream limit")
	}
}

type categoryAuth struct {
	models.ServiceRegistry
	uid uuid.UUID
}

func (s categoryAuth) Get(string) any { return s }
func (s categoryAuth) ValidateToken(_ context.Context, token string) (*models.Actor, error) {
	if token == "outsider" {
		return &models.Actor{Type: models.ActorUser, ID: uuid.NewString()}, nil
	}
	if token != "fixture" {
		return nil, errors.New("invalid")
	}
	return &models.Actor{Type: models.ActorUser, ID: s.uid.String()}, nil
}

// Actual TCP and Authorization middleware, with a synthetic JWT service.
func TestCategoryStreamPostgres(t *testing.T) {
	t.Run("categories", func(t *testing.T) { testCategoryStream(t, false) })
	t.Run("monitor", func(t *testing.T) { testCategoryStream(t, true) })
}

func testCategoryStream(t *testing.T, monitor bool) {
	f := setupScale(t)
	f.app.DB = f.db
	f.app.Auth = &authula.Auth{ServiceRegistry: categoryAuth{uid: f.uid}}
	account := uuid.New()
	f.exec(`INSERT INTO storage_accounts(id,organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,status)
 SELECT $1,$2,$3,id,$4,'fixture','fixture','active' FROM providers WHERE slug='local'`, account, f.org, f.ws, f.uid)
	t.Cleanup(func() { f.exec("DELETE FROM storage_accounts WHERE id=$1", account) })
	api := fiber.New(fiber.Config{ErrorHandler: middlewares.ErrorHandler(f.app.Logger), WriteTimeout: 3 * time.Minute})
	h := s3GatewayHandler{app: f.app}
	api.Get("/:wsId/drive/categories/status", middlewares.New(f.app).Authorization, h.DriveCategoryStatus)
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	go func() { _ = api.Listener(ln, fiber.ListenConfig{DisableStartupMessage: true}) }()
	defer api.Shutdown()
	client := http.Client{Timeout: 20 * time.Second}
	get := func(ws uuid.UUID, token, accept string, code int) io.ReadCloser {
		req, _ := http.NewRequest("GET", "http://"+ln.Addr().String()+"/"+ws.String()+"/drive/categories/status?providers=local&accounts="+account.String(), nil)
		if monitor {
			req.URL.RawQuery += "&monitor=1"
		}
		req.Header.Set("Accept", accept)
		req.Header.Set("Accept-Encoding", "gzip, deflate, br, zstd")
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		if res.StatusCode != code || res.Header.Get("Content-Encoding") != "" {
			res.Body.Close()
			t.Fatal(res.StatusCode, code)
		}
		return res.Body
	}
	const stream = "text/event-stream"
	get(f.ws, "", stream, 401).Close()
	get(f.ws, "bad", stream, 401).Close()
	get(f.ws, "outsider", stream, 403).Close()
	other := get(f.other, "fixture", "application/json", 200)
	data, _ := io.ReadAll(other)
	other.Close()
	if !bytes.Contains(data, []byte(`"total_accounts":0`)) {
		t.Fatal(string(data))
	}
	get(f.ws, "fixture", stream, 200).Close()
	deadline := time.Now().Add(10 * time.Second)
	for {
		categoryStreams.Lock()
		active := categoryStreams.users[f.uid]
		categoryStreams.Unlock()
		if active == 0 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("disconnected stream did not release slot")
		}
		time.Sleep(20 * time.Millisecond)
	}
	body := get(f.ws, "fixture", stream, 200)
	defer body.Close()
	r := bufio.NewReader(body)
	expect := func(want string) {
		t.Helper()
		line, err := r.ReadString('\n')
		if err != nil || !strings.Contains(line, want) {
			t.Fatal(want, line, err)
		}
		_, _ = r.ReadString('\n')
	}
	expect(`"queued":true`)
	if f.db.Stats().InUse != 0 {
		t.Fatal("idle stream holds database connection")
	}
	f.exec("INSERT INTO category_scans(account_id,revision,generation,indexed,failure,partial) VALUES($1,1,gen_random_uuid(),false,'',false)", account)
	expect(`"updated_at"`)
	if monitor {
		f.exec("UPDATE storage_accounts SET category_paused=true WHERE id=$1", account)
		f.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1", f.org)
		expect(`"status":"paused"`)
		f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
		expect(`"can_manage":false`)
	}
	f.exec("DELETE FROM organization_members WHERE organization_id=$1", f.org)
	expect("event: revoked")
	if rest, err := io.ReadAll(r); err != nil || strings.TrimSpace(string(rest)) != "" {
		t.Fatal("unexpected data after revocation", err)
	}
}
