package handlers

import (
	"context"
	"crypto/md5"
	"crypto/sha256"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

func (f *cleanupFixture) duplicates() cleanupGroup {
	f.t.Helper()
	var groups []cleanupGroup
	f.call("GET", "/duplicates", nil, 200, &groups)
	if len(groups) != 1 || groups[0].Items[0].FileID != groups[0].Keep.FileID || groups[0].Items[0].AccountID != groups[0].Keep.AccountID {
		f.t.Fatalf("%+v", groups)
	}
	return groups[0]
}

func TestCleanupKeepRecommendation(t *testing.T) {
	f := setupCleanup(t)
	f.drive.files["copyC"].shared = false
	f.scan()
	free := func(account uuid.UUID, day string, total any, used int64) {
		f.exec(`INSERT INTO storage_capacity_samples(account_id,day,measured_at,total_bytes,used_bytes,partial) VALUES($1,$2,now(),$3,$4,false)
 ON CONFLICT(account_id,day) DO UPDATE SET total_bytes=excluded.total_bytes,used_bytes=excluded.used_bytes`, account, day, total, used)
	}
	check := func(name, keep, reason string) {
		t.Helper()
		g := f.duplicates()
		if g.Keep.FileID != keep || g.KeepReason != reason || g.Count != 3 || g.Accounts != 2 || g.Reclaim != 2000 {
			t.Fatalf("%s: %+v", name, g)
		}
	}
	check("nothing measured", "copyA", "oldest")
	free(f.one, "2026-12-01", 5000, 4000)
	free(f.two, "2026-12-01", 5000, 1000)
	check("most free space", "copyC", "free_space")
	// Only the newest measurement counts, and an overfull account has none left.
	free(f.two, "2026-12-02", 5000, 9000)
	check("newest sample", "copyA", "free_space")
	free(f.one, "2026-12-02", nil, 0)
	check("unknown is last", "copyC", "free_space")
	free(f.one, "2026-12-02", 5000, 5000)
	check("tied", "copyA", "oldest")
	f.exec("INSERT INTO storage_capacity_accounts(account_id,kind) VALUES($1,'unlimited') ON CONFLICT(account_id) DO UPDATE SET kind='unlimited'", f.two)
	check("no limit", "copyC", "free_space")
	f.drive.files["copyB"].shared = true
	f.scan()
	check("links keep working", "copyB", "shared")
}

func TestCleanupCrossProvider(t *testing.T) {
	f := setupCleanup(t)
	content := strings.Repeat("a", 1000)
	sum, sha := fmt.Sprintf("%x", md5.Sum([]byte(content))), fmt.Sprintf("%x", sha256.Sum256([]byte(content)))
	for _, id := range []string{"copyA", "copyB", "copyC"} {
		f.drive.files[id].md5, f.drive.files[id].sha, f.drive.files[id].shared = sum, sha, false
	}
	etag, status, body, modified := sum, 200, content, time.Now().UTC()
	onRead := func() {}
	var asked string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = r.Method + " " + r.URL.Path
		w.Header().Set("ETag", `"`+etag+`"`)
		w.Header().Set("Last-Modified", modified.Format(http.TimeFormat))
		w.Header().Set("Content-Length", "1000")
		w.WriteHeader(status)
		if r.Method == http.MethodGet && status == 200 {
			fmt.Fprint(w, body)
			onRead()
		}
	}))
	defer server.Close()
	s3 := uuid.New()
	f.exec(`INSERT INTO storage_accounts(id,organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,status) SELECT $1,$2,$3,id,$4,'archive',$5,'active' FROM providers WHERE slug='s3_compatible'`, s3, f.org, f.ws, f.uid, s3.String())
	google := f.app.Connectors.Credentials
	f.app.Connectors.AllowPrivateEndpoints = true
	f.app.Connectors.Credentials = func(ctx context.Context, id uuid.UUID) ([]byte, error) {
		if id == s3 {
			return fmt.Appendf(nil, `{"endpoint":%q,"bucket":"bucket","access_key_id":"test","secret_access_key":"test","secure":false,"region":"us-east-1"}`, strings.TrimPrefix(server.URL, "http://")), nil
		}
		return google(ctx, id)
	}
	f.app.AccountsChanged()
	f.exec("INSERT INTO category_scans(account_id,revision,generation,indexed,failure,partial) VALUES($1,1,gen_random_uuid(),true,'',false)", s3)
	key := categoryObjectKey("old/a.txt")
	f.exec(`INSERT INTO category_local_files(account_id,object_key,generation,category,search_name,entry) VALUES
 ($1,$2,gen_random_uuid(),'other','a','{"name":"a.txt","prefix":"old/","type":"file","size":1000,"last_modified":"2026-01-01T00:00:00Z","md5":"`+sum+`"}'),
 ($1,'size',gen_random_uuid(),'other','b','{"name":"b.txt","type":"file","size":999,"last_modified":"2026-01-01T00:00:00Z","md5":"`+sum+`"}'),
 ($1,'alone1',gen_random_uuid(),'other','c','{"name":"c","type":"file","size":7,"last_modified":"2026-01-01T00:00:00Z","md5":"ffffffffffffffffffffffffffffffff"}'),
 ($1,'alone2',gen_random_uuid(),'other','d','{"name":"d","type":"file","size":7,"last_modified":"2026-01-01T00:00:00Z","md5":"ffffffffffffffffffffffffffffffff"}')`, s3, key)
	f.call("POST", "/scan", map[string]any{"start": true}, 200, nil)

	// Storage without a quota keeps its copy, so every Google copy is extra.
	// Copies that only exist on S3 have nothing this page can move to Trash.
	g := f.duplicates()
	if g.Keep != (cleanupRef{s3, key}) || g.KeepReason != "no_quota" || g.Count != 4 || g.Accounts != 3 || g.Reclaim != 3000 || len(g.Items) != 4 || len(g.Items[0].Actions) != 0 {
		t.Fatalf("%+v", g)
	}
	var total struct {
		Duplicates struct{ Groups, Count, Bytes int64 }
	}
	f.call("GET", "/summary", nil, 200, &total)
	if d := total.Duplicates; d.Groups != 1 || d.Count != 3 || d.Bytes != 3000 {
		t.Fatal(d)
	}

	copyA := f.list("large&min_bytes=1000")["copyA"]
	refused := func(name string, keep cleanupRef) {
		t.Helper()
		if r := f.act("trash", "duplicate", copyA, &keep); r.Code != "keep_invalid" || f.drive.wrote() != "" {
			t.Fatalf("%s: %+v", name, r)
		}
	}
	etag = strings.Repeat("a", 32)
	refused("replaced object", g.Keep)
	etag = sum + "-2"
	refused("multipart object", g.Keep)
	etag, status = sum, 404
	refused("missing object", g.Keep)
	status = 200
	refused("unknown object", cleanupRef{s3, "nope"})
	// Size and ETag match in all of these, only the bytes or the time differ.
	body = strings.Repeat("b", 1000)
	refused("other content", g.Keep)
	body = content[:999]
	refused("short content", g.Keep)
	body = content
	f.drive.files["copyA"].sha = strings.Repeat("0", 64)
	f.call("POST", "/scan", map[string]any{"start": true}, 200, nil)
	copyA = f.list("large&min_bytes=1000")["copyA"]
	refused("other SHA-256", g.Keep)
	f.drive.files["copyA"].sha = sha
	f.call("POST", "/scan", map[string]any{"start": true}, 200, nil)
	copyA = f.list("large&min_bytes=1000")["copyA"]
	onRead = func() { modified = modified.Add(time.Minute) }
	refused("replaced after it was read", g.Keep)
	onRead = func() {}
	if r := f.act("trash", "duplicate", copyA, &g.Keep); !r.OK || f.drive.wrote() != "trash copyA" || asked != "HEAD /bucket/old/a.txt" {
		t.Fatal(r, asked)
	}
	// An S3 copy itself can never be removed here.
	if r := f.act("trash", "duplicate", cleanupItem{AccountID: s3, FileID: key, Version: "x"}, &cleanupRef{f.one, "copyB"}); r.Code != "denied" {
		t.Fatal(r)
	}
}

func TestObjectMD5(t *testing.T) {
	const sum = "0123456789abcdef0123456789abcdef"
	for _, c := range [][3]string{{"s3_compatible", sum, sum}, {"s3_compatible", strings.ToUpper(sum), sum}, {"s3_compatible", sum + "-2", ""}, {"s3_compatible", "", ""}, {"oauth2_cloud", sum, ""}} {
		if got := objectMD5(c[0], c[1]); got != c[2] {
			t.Fatal(c, got)
		}
	}
}
