package handlers

import (
	"bytes"
	"crypto/md5"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// readOnlyS3 serves fixed objects of one bucket.
func readOnlyS3(t *testing.T, files map[string][]byte) string {
	modified := time.Now().UTC().Truncate(time.Second)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := strings.TrimPrefix(strings.TrimPrefix(r.URL.Path, "/bucket"), "/")
		q := r.URL.Query()
		switch {
		case r.Method != "GET" && r.Method != "HEAD":
			w.WriteHeader(http.StatusForbidden)
		case q.Has("versioning"):
			io.WriteString(w, `<VersioningConfiguration/>`)
		case q.Has("location"):
			io.WriteString(w, `<LocationConstraint/>`)
		case key == "":
			fmt.Fprint(w, `<ListBucketResult><IsTruncated>false</IsTruncated>`)
			for name, data := range files {
				if strings.HasPrefix(name, q.Get("prefix")) {
					fmt.Fprintf(w, `<Contents><Key>%s</Key><Size>%d</Size><ETag>"%x"</ETag><LastModified>%s</LastModified></Contents>`, name, len(data), md5.Sum(data), modified.Format(time.RFC3339))
				}
			}
			fmt.Fprint(w, `</ListBucketResult>`)
		case files[key] == nil:
			w.WriteHeader(http.StatusNotFound)
		default:
			w.Header().Set("ETag", fmt.Sprintf(`"%x"`, md5.Sum(files[key])))
			http.ServeContent(w, r, "", modified, bytes.NewReader(files[key]))
		}
	}))
	t.Cleanup(server.Close)
	return strings.TrimPrefix(server.URL, "http://")
}

// The real queue, mover, pool engine and placement: S3 into a virtual pool
// whose only member is a local folder.
func TestTransferVirtualPoolEndToEnd(t *testing.T) {
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("LOCAL_STORAGE_ROOT", dir)
	if err = os.Mkdir(filepath.Join(dir, "member"), 0o700); err != nil {
		t.Fatal(err)
	}
	blob := "cloudrive-" + uuid.NewString()
	big := bytes.Repeat([]byte("0123456789abcdef"), 600_000) // more than one chunk
	files := map[string][]byte{"big.bin": big, "empty.txt": {}, blob: []byte("bytes of some pool")}
	endpoint := readOnlyS3(t, files)

	f := &transferFixture{poolFixture: setupPools(t)}
	(&s3GatewayHandler{app: f.app}).RegisterTransfer(f.api.Group("/v1"), func(c fiber.Ctx) error { return c.Next() })
	account := func(where string, credentials any) uuid.UUID {
		var provider uuid.UUID
		if err := f.db.QueryRow("SELECT id FROM providers WHERE " + where + " LIMIT 1").Scan(&provider); err != nil {
			t.Fatal(err)
		}
		raw, _ := json.Marshal(credentials)
		id := uuid.New()
		if err := f.app.Repositories.StorageAccount.Create(t.Context(), models.StorageAccount{ID: id, OrganizationID: f.org, WorkspaceID: f.ws, ProviderID: provider,
			OwnerUserID: f.uid, DisplayName: where, ExternalAccountID: id.String(), Status: "active"}, raw); err != nil {
			t.Fatal(err)
		}
		return id
	}
	f.src = account("protocol='s3_compatible' AND slug NOT LIKE '%b2%' AND slug NOT LIKE '%backblaze%'",
		fiber.Map{"access_key_id": "k", "secret_access_key": "s", "endpoint": endpoint, "bucket": "bucket", "region": "us-east-1", "secure": false})
	member := account("slug='local'", fiber.Map{"subfolder": "member"})
	var pool uuid.UUID
	if err = f.db.QueryRow(`INSERT INTO virtual_pools(workspace_id,name) VALUES($1,'Real') RETURNING id`, f.ws).Scan(&pool); err != nil {
		t.Fatal(err)
	}
	f.exec(`INSERT INTO virtual_pool_members(pool_id,account_id) VALUES($1,$2)`, pool, member)
	conn, err := VirtualConnector(t.Context(), f.app, f.ws, pool)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		for _, table := range []string{"virtual_blobs", "virtual_placements", "virtual_objects", "virtual_uploads", "virtual_rotations", "virtual_pool_members"} {
			f.exec("DELETE FROM "+table+" WHERE pool_id=$1", pool)
		}
		f.exec("DELETE FROM virtual_pools WHERE id=$1", pool)
	})
	f.worker()

	body := f.body("copy")
	body["items"] = []fiber.Map{{"key": "big.bin"}, {"key": "empty.txt"}, {"key": blob}}
	body["destination"] = fiber.Map{"virtual_pool_id": pool, "key": ""}
	j := f.create(body)
	f.approve(j.ID)
	j = f.wait(j.ID, "completed")
	eq(t, "files", j.FilesDone, int64(2))
	if left := f.items(j.ID, "unsupported"); len(left) != 1 || left[0].Reason != "pool_file" {
		t.Fatalf("pool file %+v", left)
	}
	r, _, err := conn.GetObject(t.Context(), "big.bin")
	if err != nil {
		t.Fatal(err)
	}
	got, err := io.ReadAll(r)
	r.Close()
	if err != nil || !bytes.Equal(got, big) {
		t.Fatal("wrong bytes", len(got), err)
	}
	stored, err := os.ReadDir(filepath.Join(dir, "member"))
	if err != nil || len(stored) != 1 || !connectors.IsVirtualBlob(stored[0].Name()) {
		t.Fatal(stored, err)
	}

	// What the trash step compares later must not change by itself.
	var version string
	if err = f.db.QueryRow(`SELECT dest_version FROM storage_transfer_items WHERE job_id=$1 AND source_key='big.bin'`, j.ID).Scan(&version); err != nil {
		t.Fatal(err)
	}
	again, err := VirtualConnector(t.Context(), f.app, f.ws, pool)
	if err != nil {
		t.Fatal(err)
	}
	if n, err := connectors.MoverStat(t.Context(), again, connectors.MoverRef{Key: "big.bin"}); err != nil || version == "" || n.Version != version {
		t.Fatal("version is not stable", n, version, err)
	}
	// The next transfer finds the names taken.
	body["idempotency_key"] = uuid.New()
	j = f.create(body)
	j = f.wait(j.ID, "review")
	eq(t, "conflicts", j.Conflicts, int64(2))
}

var _ connectors.MoverPool = (*virtualEngine)(nil)
var _ connectors.MoverPool = (*sharedPool)(nil)
