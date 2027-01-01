package handlers

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type driveReply struct {
	ID     string
	Offset int64
	State  string
}

func driveRequests(t *testing.T, f *poolFixture, h *s3GatewayHandler) func(string, string, string, string, int) driveReply {
	h.RegisterDriveUploads(f.api, f.api, func(c fiber.Ctx) error { return c.Next() })
	base := fmt.Sprintf("/workspaces/%s/drive/%s/uploads", f.ws, f.owner)
	return func(method, suffix, body, offset string, status int) driveReply {
		t.Helper()
		req := httptest.NewRequest(method, base+suffix, strings.NewReader(body))
		req.Header.Set("Upload-Offset", offset)
		resp, err := f.api.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		raw, err := io.ReadAll(resp.Body)
		if err != nil || resp.StatusCode != status || strings.Contains(string(raw), "secret-session") {
			t.Fatalf("%s %s got %d %s %v", method, suffix, resp.StatusCode, raw, err)
		}
		var r driveReply
		if status == 200 && json.Unmarshal(raw, &r) != nil {
			t.Fatal(string(raw))
		}
		return r
	}
}

func driveBody(key string, size int) string {
	return fmt.Sprintf(`{"idempotency_key":"%s","key":"%s","size":%d}`, uuid.New(), key, size)
}

func TestDriveUploadResumableLocal(t *testing.T) {
	f := setupPools(t)
	root := t.TempDir()
	t.Setenv("LOCAL_STORAGE_ROOT", root)
	dir := filepath.Join(root, "account")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	f.exec("UPDATE storage_accounts SET provider_id=(SELECT id FROM providers WHERE slug='local') WHERE id=$1", f.owner)
	f.app.Connectors.Credentials = func(context.Context, uuid.UUID) ([]byte, error) { return []byte(`{"subfolder":"account"}`), nil }
	h := &s3GatewayHandler{app: f.app}
	call := driveRequests(t, f, h)
	call("POST", "", driveBody("../bad", 3), "", 400)
	if err := os.Symlink(root, filepath.Join(dir, "link")); err != nil {
		t.Fatal(err)
	}
	call("POST", "", driveBody("link/escape", 3), "", 403)
	empty := call("POST", "", driveBody("empty", 0), "", 200)
	if call("PUT", "/"+empty.ID+"/chunk", "", "0", 200).State != "done" {
		t.Fatal("empty file")
	}
	body := driveBody("file", 6)
	session := call("POST", "", body, "", 200)
	if session.ID == "" || call("POST", "", body, "", 200) != session {
		t.Fatal(session)
	}
	url := "/" + session.ID
	chunk := url + "/chunk"
	call("PUT", chunk, "abc", "", 400)
	call("PUT", chunk, "abc", "1", 409)
	f.exec("UPDATE drive_uploads SET lease=uuidv7(),lease_until=now()+interval '1 minute' WHERE id=$1", session.ID)
	call("PUT", chunk, "abc", "0", 429)
	f.exec("UPDATE drive_uploads SET lease_until=now()-interval '1 minute' WHERE id=$1", session.ID)
	call("PUT", chunk, "abc", "0", 200)
	if call("GET", url, "", "", 200).Offset != 3 {
		t.Fatal("wrong offset")
	}
	if _, err := os.Stat(filepath.Join(dir, "file")); !os.IsNotExist(err) {
		t.Fatal("published early")
	}
	f.exec("UPDATE organization_members SET role='member' WHERE user_id=$1", f.uid)
	call("PUT", chunk, "def", "3", 403)
	f.exec("UPDATE organization_members SET role='admin' WHERE user_id=$1", f.uid)
	call("PUT", chunk, "defg", "3", 400)
	if call("PUT", chunk, "def", "3", 200).State != "done" {
		t.Fatal("not finalized")
	}
	raw, err := os.ReadFile(filepath.Join(dir, "file"))
	if err != nil || string(raw) != "abcdef" {
		t.Fatal(err, string(raw))
	}
	if call("POST", "", body, "", 200).State != "done" {
		t.Fatal("lost completion")
	}
	for _, abort := range []bool{true, false} {
		id := call("POST", "", driveBody("cancel", 7), "", 200).ID
		call("PUT", "/"+id+"/chunk", "abc", "0", 200)
		if abort {
			if call("DELETE", "/"+id, "", "", 200).State != "aborted" {
				t.Fatal("abort")
			}
		} else {
			f.exec("UPDATE drive_uploads SET updated_at=now()-interval '25 hours' WHERE id=$1", id)
			if err = h.sweepDriveUploads(t.Context()); err != nil {
				t.Fatal(err)
			}
			call("GET", "/"+id, "", "", 404)
		}
		if files, _ := filepath.Glob(filepath.Join(dir, ".cloudrive-upload-*")); len(files) > 0 {
			t.Fatal(files)
		}
	}
}

func TestDriveUploadResumableGoogle(t *testing.T) {
	f := setupUploads(t)
	f.app.Connectors = &connectors.Registry{GoogleClientID: "id", GoogleClientSecret: "secret", Credentials: func(context.Context, uuid.UUID) ([]byte, error) {
		return []byte(`{"access_token":"owner","refresh_token":"r"}`), nil
	}}
	call := driveRequests(t, f.poolFixture, &s3GatewayHandler{app: f.app})
	const block = 256 << 10
	session := call("POST", "", driveBody("file", block+1), "", 200)
	var sealed string
	if err := f.db.QueryRow("SELECT provider_session FROM drive_uploads WHERE id=$1", session.ID).Scan(&sealed); err != nil || sealed == "" || strings.Contains(sealed, "secret-session") {
		t.Fatal("session encryption", err)
	}
	url := "/" + session.ID
	call("PUT", url+"/chunk", "abc", "0", 400)
	call("PUT", url+"/chunk", strings.Repeat("x", block), "0", 200)
	f.exec("UPDATE drive_uploads SET sent=0 WHERE id=$1", session.ID)
	if call("GET", url, "", "", 200).Offset != block {
		t.Fatal("provider offset")
	}
	if call("PUT", url+"/chunk", "y", "262144", 200).State != "done" {
		t.Fatal("not done")
	}
	f.exec("UPDATE storage_accounts SET category_epoch=uuidv7() WHERE id=$1", f.owner)
	call("GET", url, "", "", 404)
}
