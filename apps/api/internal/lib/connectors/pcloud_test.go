package connectors

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/google/uuid"
)

type pcTransport struct{ local *url.URL }

func (tr pcTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	req := r.Clone(r.Context())
	req.Host = req.URL.Host
	req.URL.Host = tr.local.Host
	req.URL.Scheme = "http"
	return http.DefaultTransport.RoundTrip(req)
}

func pcMock(t *testing.T, handler http.HandlerFunc) *pcloudConnector {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.RawQuery != "" {
			t.Error("unexpected query")
		}
		if r.Host == "c1.pcloud.com" {
			if r.Method != "GET" || r.Header.Get("Authorization") != "" {
				t.Error("unexpected CDN request")
			}
			handler(w, r)
			return
		}
		if r.Host != "eapi.pcloud.com" && r.Host != "api.pcloud.com" || r.Method != "POST" {
			t.Error("unexpected API destination")
		}
		if r.URL.Path != "/uploadfile" {
			if r.ParseForm() != nil || r.PostForm.Get("timeformat") != "timestamp" {
				t.Error("invalid form")
			}
			if r.PostForm.Get("getauth") == "" && r.PostForm.Get("auth") != "test" {
				t.Error("missing token")
			}
		}
		handler(w, r)
	}))
	t.Cleanup(server.Close)
	u, _ := url.Parse(server.URL)
	c, err := newPCloudConnector(AccountInput{}, Credentials{"auth": "test"})
	if err != nil {
		t.Fatal(err)
	}
	c.client.Transport = pcTransport{u}
	return c
}

func TestPCloudRegistry(t *testing.T) {
	for _, host := range []string{"api.pcloud.com", "eapi.pcloud.com", "bad.example", "api.pcloud.com@bad.example"} {
		r := Registry{Credentials: func(context.Context, uuid.UUID) ([]byte, error) {
			return []byte(fmt.Sprintf(`{"host":%q,"auth":"test"}`, host)), nil
		}}
		conn, err := r.For(t.Context(), AccountInput{}, "pcloud", "pcloud")
		if strings.Contains(host, "bad") {
			if err == nil {
				t.Fatal("accepted unknown host")
			}
			continue
		}
		if err != nil || conn.(*pcloudConnector).host != host {
			t.Fatal("wrong host")
		}
	}
	if _, err := newPCloudConnector(AccountInput{}, Credentials{}); !errors.Is(err, ErrDenied) {
		t.Fatal(err)
	}
	if _, err := newPCloudConnector(AccountInput{Settings: []byte(`{"root_prefix":"../x"}`)}, Credentials{"auth": "test"}); err != ErrInvalidPath {
		t.Fatal(err)
	}
}

func TestPCloudLoginAndQuota(t *testing.T) {
	var logins atomic.Int32
	c := pcMock(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/userinfo" {
			t.Error("expected userinfo")
		}
		if r.Form.Get("getauth") == "1" {
			logins.Add(1)
			if r.Form.Get("username") == "" || r.Form.Get("password") == "" {
				t.Error("missing login fields")
			}
			fmt.Fprint(w, `{"result":0,"auth":"test"}`)
			return
		}
		if r.Form.Get("getquota") != "1" {
			t.Error("missing quota flag")
		}
		fmt.Fprint(w, `{"result":0,"usedquota":10,"quota":100}`)
	})
	c.auth, c.email, c.password = "", "a", "b"
	for range 2 {
		used, total, err := c.Quota(t.Context())
		if err != nil || used != 10 || total != 100 {
			t.Fatal(used, total, err)
		}
	}
	if logins.Load() != 1 {
		t.Fatal("login not cached")
	}
}

const pcListing = `{"result":0,"metadata":{"folderid":0,"contents":[{"name":"z.txt","fileid":7,"size":4,"modified":11,"contenttype":"text/plain"},{"name":"docs","isfolder":true,"folderid":9,"contents":[{"name":"note","fileid":1}]}]}}`

func pcFiles(t *testing.T, next http.HandlerFunc) *pcloudConnector {
	return pcMock(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/listfolder" {
			switch r.Form.Get("folderid") {
			case "0":
				fmt.Fprint(w, pcListing)
			case "9":
				fmt.Fprint(w, `{"result":0,"metadata":{"folderid":9,"contents":[{"name":"note","fileid":1}]}}`)
			default:
				t.Error("wrong folder")
			}
			return
		}
		next(w, r)
	})
}

func TestPCloudPagesAndScope(t *testing.T) {
	c := pcFiles(t, func(http.ResponseWriter, *http.Request) { t.Error("unexpected operation") })
	ctx := t.Context()
	p, err := c.ListObjects(ctx, "", "/", "", 1)
	if err != nil || !p.IsTruncated || len(p.FolderObjects) != 1 || p.FolderObjects[0].ID != "d9" || p.CommonPrefixes[0] != "docs/" {
		t.Fatal(p, err)
	}
	p, err = c.ListObjects(ctx, "", "/", p.NextContinuationToken, 1)
	if err != nil || p.IsTruncated || len(p.Objects) != 1 || p.Objects[0].ID != "f7" || p.Objects[0].LastModified.Unix() != 11 {
		t.Fatal(p, err)
	}
	p, err = c.ListObjects(ctx, "", "", "", 10)
	if err != nil || len(p.Objects) != 2 || p.Objects[0].Key != "docs/note" {
		t.Fatal(p, err)
	}
	c.root = "docs"
	p, err = c.ListObjects(ctx, "", "/", "", 10)
	if err != nil || len(p.Objects) != 1 || p.Objects[0].Key != "note" {
		t.Fatal(p, err)
	}
	if _, err = c.StatObject(ctx, "z.txt"); err != ErrMissing {
		t.Fatal(err)
	}
	for _, key := range []string{"/x", "../x", "a/../x", "x\\y", "./file", "a//b", "bad\n"} {
		if _, err = c.StatObject(ctx, key); err != ErrInvalidPath {
			t.Fatal(key, err)
		}
		if _, err = c.ListObjects(ctx, key, "/", "", 1); err != ErrInvalidPath {
			t.Fatal(key, err)
		}
		for _, action := range []string{"rename", "move"} {
			if _, _, err = c.Drive(ctx, DriveOperation{Action: action, Key: "note", Destination: key}); err != ErrInvalidPath {
				t.Fatal(key, err)
			}
		}
	}
}

func TestPCloudDownload(t *testing.T) {
	for _, tc := range []struct {
		host, requested, returned, want string
		failure                         error
	}{
		{"c1.pcloud.com", "", "", "abcd", nil},
		{"c1.pcloud.com", "bytes=-2", "bytes 2-3/4", "cd", nil},
		{"c1.pcloud.com", "bytes=2-", "bytes 0-1/4", "", ErrNotSupported},
		{"c1.pcloud.com", "bytes=9-", "", "", ErrNotSupported},
		{"c1.pcloud.com", "bytes=2-", "", "", ErrNotSupported},
		{"c1.pcloud.com@localhost", "", "", "", errPCResponse},
	} {
		c := pcFiles(t, func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/getfilelink" {
				if r.Form.Get("fileid") != "7" {
					t.Error("wrong file")
				}
				fmt.Fprintf(w, `{"result":0,"hosts":[%q],"path":"/file"}`, tc.host)
				return
			}
			if r.Host != "c1.pcloud.com" {
				t.Error("unsafe download")
			}
			if tc.returned != "" {
				if r.Header.Get("Range") != "bytes=2-3" {
					t.Error("wrong range")
				}
				w.Header().Set("Content-Range", tc.returned)
				w.WriteHeader(206)
			}
			fmt.Fprint(w, tc.want)
		})
		body, obj, err := c.Drive(t.Context(), DriveOperation{Action: "download", Key: "z.txt", ID: "f7", Range: tc.requested})
		if err != tc.failure {
			t.Fatal(err)
		}
		if err == nil {
			data, err := io.ReadAll(body)
			body.Close()
			if err != nil || string(data) != tc.want || obj.Size != 4 || obj.ContentType != "text/plain" {
				t.Fatal(obj, err)
			}
		}
	}
}

func TestPCloudMutations(t *testing.T) {
	for _, tc := range []struct{ key, action, dest, method, param, value string }{
		{"new", "folder", "", "createfolder", "name", "new"},
		{"docs", "rename", "other", "renamefolder", "toname", "other"},
		{"z.txt", "rename", "other", "renamefile", "toname", "other"},
		{"z.txt", "move", "docs", "renamefile", "tofolderid", "9"},
		{"docs/note", "move", "", "renamefile", "tofolderid", "0"},
		{"docs", "trash", "", "deletefolderrecursive", "folderid", "9"},
		{"z.txt", "trash", "", "deletefile", "fileid", "7"},
		{"z.txt", "delete", "", "deletefile", "fileid", "7"},
	} {
		t.Run(tc.method+tc.action, func(t *testing.T) {
			var count atomic.Int32
			c := pcFiles(t, func(w http.ResponseWriter, r *http.Request) {
				count.Add(1)
				if r.URL.Path != "/"+tc.method || r.Form.Get(tc.param) != tc.value {
					t.Error("wrong mutation")
				}
				fmt.Fprint(w, `{"result":0}`)
			})
			_, _, err := c.Drive(t.Context(), DriveOperation{Action: tc.action, Key: tc.key, Destination: tc.dest})
			if err != nil || count.Load() != 1 {
				t.Fatal(err)
			}
		})
	}
}

type pcZeros struct{}

func (pcZeros) Read(b []byte) (int, error) { clear(b); return len(b), nil }

func TestPCloudUpload(t *testing.T) {
	c := pcFiles(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/uploadfile" {
			t.Error("wrong upload method")
		}
		mr, err := r.MultipartReader()
		if err != nil {
			t.Error(err)
			return
		}
		fields := map[string]string{}
		for {
			part, err := mr.NextPart()
			if err == io.EOF {
				break
			}
			if err != nil {
				t.Error(err)
				return
			}
			if part.FileName() == "" {
				data, _ := io.ReadAll(part)
				fields[part.FormName()] = string(data)
				continue
			}
			if fields["auth"] != "test" || fields["folderid"] != "9" || fields["nopartial"] != "1" || fields["renameifexists"] != "1" || part.FileName() != "new" {
				t.Error("bad upload fields")
			}
			n, err := io.Copy(io.Discard, part)
			if err != nil {
				t.Error(err)
			}
			fmt.Fprintf(w, `{"result":0,"metadata":[{"fileid":11,"name":"new","size":%d}]}`, n)
		}
	})
	for _, size := range []int64{0, 64 << 20, -1, 64<<20 + 1} {
		obj, err := c.PutObject(t.Context(), "docs/new", pcZeros{}, size, "")
		if size < 0 || size > 64<<20 {
			if err != ErrNotSupported {
				t.Fatal(err)
			}
			continue
		}
		if err != nil || obj.Size != size || obj.ID != "f11" {
			t.Fatal(obj, err)
		}
	}
}

func TestPCloudRejectUnsafeEdits(t *testing.T) {
	c := pcFiles(t, func(http.ResponseWriter, *http.Request) { t.Error("unexpected write") })
	for _, tc := range []struct {
		op   DriveOperation
		want error
	}{
		{DriveOperation{Action: "move", Key: "docs", Destination: "docs/sub"}, ErrInvalidPath},
		{DriveOperation{Action: "rename", Key: "docs", Destination: "z.txt"}, ErrCollision},
		{DriveOperation{Action: "trash", Key: "z.txt", ID: "f9"}, ErrMissing},
		{DriveOperation{Action: "folder", Key: "docs"}, ErrCollision},
		{DriveOperation{Action: "delete", Key: "docs"}, ErrNotSupported},
		{DriveOperation{Action: "upload", Key: "z.txt", Body: strings.NewReader("")}, errUploadName},
		{DriveOperation{Action: "trash", Key: ""}, ErrInvalidPath},
		{DriveOperation{Action: "star", Key: "z.txt"}, ErrNotSupported},
	} {
		if _, _, err := c.Drive(t.Context(), tc.op); err != tc.want {
			t.Fatal(tc.op.Action, err)
		}
	}
	if _, err := c.CreateMultipartUpload(t.Context(), "k", ""); err != ErrNotSupported {
		t.Fatal(err)
	}
}

func TestPCloudErrors(t *testing.T) {
	for _, tc := range []struct {
		reply string
		want  error
	}{
		{`{"result":2000,"error":"sensitive"}`, ErrDenied},
		{`{"result":2009}`, ErrMissing},
		{`{"result":2004}`, ErrCollision},
		{`{}`, errPCResponse},
		{`invalid`, errPCResponse},
	} {
		c := pcMock(t, func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, tc.reply) })
		if _, _, err := c.Quota(t.Context()); !errors.Is(err, tc.want) {
			t.Fatal("incorrect provider error")
		}
	}
}

func TestPCloudMoveFolder(t *testing.T) {
	var moved atomic.Bool
	c := pcMock(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/listfolder":
			if r.Form.Get("folderid") == "0" {
				fmt.Fprint(w, `{"result":0,"metadata":{"folderid":0,"contents":[{"name":"a","folderid":1,"isfolder":true},{"name":"b","folderid":2,"isfolder":true}]}}`)
			} else {
				fmt.Fprint(w, `{"result":0,"metadata":{"folderid":2,"contents":[]}}`)
			}
		case "/renamefolder":
			moved.Store(r.Form.Get("folderid") == "1" && r.Form.Get("tofolderid") == "2")
			fmt.Fprint(w, `{"result":0}`)
		default:
			t.Error("unexpected method")
		}
	})
	_, _, err := c.Drive(t.Context(), DriveOperation{Action: "move", Key: "a", Destination: "b", ID: "d1"})
	if err != nil || !moved.Load() {
		t.Fatal("move failed")
	}
}

func TestPCloudShortUpload(t *testing.T) {
	c := pcFiles(t, func(w http.ResponseWriter, r *http.Request) {
		if _, err := io.Copy(io.Discard, r.Body); err == nil {
			t.Error("accepted truncated upload")
		}
	})
	if _, err := c.PutObject(t.Context(), "new", strings.NewReader("x"), 10, ""); err == nil {
		t.Fatal("short upload succeeded")
	}
}

func TestPCloudRedirect(t *testing.T) {
	c := pcMock(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/userinfo" {
			t.Error("redirect followed")
		}
		http.Redirect(w, r, "https://other.example/target", 307)
	})
	if _, _, err := c.Quota(t.Context()); err == nil {
		t.Fatal("redirect succeeded")
	}
}
