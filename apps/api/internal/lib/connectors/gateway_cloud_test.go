package connectors

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/oauth2"
)

func cloudContext(t *testing.T, f driveHTTP) (context.Context, oauth2.TokenSource) {
	return context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: f}),
		freshToken{}
}

// freshToken returns a new token each time: oauth2.NewClient writes to it.
type freshToken struct{}

func (freshToken) Token() (*oauth2.Token, error) {
	return &oauth2.Token{AccessToken: "synthetic"}, nil
}

// laggyDrive is a Google Drive whose search does not see new files at once.
type laggyDrive struct {
	mu    sync.Mutex
	files []driveFile
	body  map[string]string
	lag   bool
}

func (d *laggyDrive) serve(r *http.Request) (*http.Response, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	const stamp = "2026-01-02T03:04:05.000Z"
	show := func(f driveFile) string {
		return fmt.Sprintf(`{"id":%q,"name":%q,"mimeType":%q,"size":"%d","modifiedTime":%q,"parents":[%q],"trashed":%v}`,
			f.ID, f.Name, f.MimeType, len(d.body[f.ID]), stamp, f.Parents[0], f.Trashed)
	}
	add := func(name, mime, parent, body string) string {
		f := driveFile{ID: fmt.Sprintf("id%d", len(d.files)), Name: name, MimeType: mime, Parents: []string{parent}}
		d.files = append(d.files, f)
		d.body[f.ID] = body
		return show(f)
	}
	id := r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]
	switch {
	case r.Method == "POST" && strings.HasPrefix(r.URL.Path, "/upload/"):
		raw, err := io.ReadAll(r.Body)
		if err != nil {
			return nil, err
		}
		_, rest, _ := strings.Cut(string(raw), `{"name":"`)
		name, rest, _ := strings.Cut(rest, `","parents":["`)
		parent, rest, _ := strings.Cut(rest, `"]}`)
		_, rest, _ = strings.Cut(rest, "Content-Type: ")
		_, rest, _ = strings.Cut(rest, "\r\n\r\n")
		return driveReply(200, add(name, "text/plain", parent, rest[:strings.LastIndex(rest, "\r\n--")]))
	case r.Method == "POST":
		raw, _ := io.ReadAll(r.Body)
		_, rest, _ := strings.Cut(string(raw), `"name":"`)
		name, rest, _ := strings.Cut(rest, `"`)
		_, rest, _ = strings.Cut(rest, `"parents":["`)
		parent, _, _ := strings.Cut(rest, `"`)
		return driveReply(200, add(name, folderMime, parent, ""))
	case r.URL.Path == "/drive/v3/files":
		var found []string
		for _, f := range d.files {
			q := r.URL.Query().Get("q")
			if !d.lag && !f.Trashed && strings.Contains(q, driveQuote(f.Parents[0])+" in parents") && (!strings.HasPrefix(q, "name") || strings.HasPrefix(q, "name = "+driveQuote(f.Name))) {
				found = append(found, show(f))
			}
		}
		return driveReply(200, `{"files":[`+strings.Join(found, ",")+`]}`)
	}
	for i, f := range d.files {
		if f.ID != id {
			continue
		}
		switch {
		case r.Method == "PATCH":
			raw, err := io.ReadAll(r.Body)
			if err != nil {
				return nil, err
			}
			d.body[id] = string(raw)
			return driveReply(200, "{}")
		case r.Method == "DELETE":
			d.files = append(d.files[:i:i], d.files[i+1:]...)
			return driveReply(204, "")
		case r.URL.Query().Get("alt") == "media":
			return driveReply(200, d.body[id])
		}
		return driveReply(200, show(f))
	}
	return driveReply(404, "{}")
}

func TestGatewayGoogleOverwrite(t *testing.T) {
	d := &laggyDrive{body: map[string]string{}}
	ctx, src := cloudContext(t, d.serve)
	google := &gdriveConnector{rootFolder: "top", paths: map[string]driveFile{}, tokenSrc: src}
	conn := WithoutVirtualBlobs(gatewayTree{google, &Registry{StagingDir: t.TempDir()}, "acc"})
	put := func(key, body string) (Object, error) {
		return conn.PutObject(ctx, key, strings.NewReader(body), int64(len(body)), "text/plain")
	}
	// Clients upload several files into a new folder at once.
	var wg sync.WaitGroup
	for i := range 8 {
		wg.Go(func() {
			if _, err := put(fmt.Sprintf("new/%d.txt", i), "x"); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	if len(d.files) != 9 {
		t.Fatalf("%d files and folders, want 9", len(d.files))
	}
	old, err := put("doc.txt", "one")
	if err != nil {
		t.Fatal(err)
	}
	d.lag = true // the search has not caught up with that upload
	next, err := put("doc.txt", "longer")
	if err != nil || len(d.files) != 10 || next.ETag == old.ETag || !strings.HasSuffix(next.ETag, "-1") {
		t.Fatal(len(d.files), old, next, err)
	}
	d.lag = false
	stat, err := conn.StatObject(ctx, "doc.txt")
	if err != nil || stat.ETag != next.ETag || stat.Size != 6 {
		t.Fatal(stat, err)
	}
	// Trashed on the web in the meantime: this must become a new file.
	d.files[9].Trashed = true
	if _, err = put("doc.txt", "again"); err != nil || len(d.files) != 11 {
		t.Fatal(len(d.files), err)
	}

	d.files = append(d.files, driveFile{ID: "gdoc", Name: "notes", MimeType: "application/vnd.google-apps.document", Parents: []string{"top"}})
	keys := listTree(t, ctx, conn, "", "/", "", 1000)
	if strings.Join(keys, " ") != "doc.txt new/" {
		t.Fatal(keys)
	}
	for _, key := range []string{"new", "notes"} {
		if _, err := conn.StatObject(ctx, key); !errors.Is(err, ErrMissing) {
			t.Error(key, err)
		}
		if _, _, err := conn.GetObject(ctx, key); !errors.Is(err, ErrMissing) {
			t.Error(key, err)
		}
	}
	if _, err := put("notes", "x"); !errors.Is(err, ErrCollision) {
		t.Fatal("overwrote a document", err)
	}
	// Two files with one name: neither may be deleted by guessing.
	d.files = append(d.files, driveFile{ID: "twin", Name: "doc.txt", MimeType: "text/plain", Parents: []string{"top"}})
	if keys = listTree(t, ctx, conn, "doc", "", "", 1000); len(keys) != 1 {
		t.Fatal(keys)
	}
	if err := conn.DeleteObject(ctx, "doc.txt"); !errors.Is(err, ErrAmbiguousPath) {
		t.Fatal(err)
	}
}

func TestGatewayLargeUploads(t *testing.T) {
	const size = onedriveMaxPut + 5
	var sent int64
	var calls []string
	var ranges []string
	entry := fmt.Sprintf(`{"id":"file","name":"big","size":%d,"server_modified":"2026-01-02T03:04:05Z","lastModifiedDateTime":"2026-01-02T03:04:05Z"}`, size)
	ctx, src := cloudContext(t, func(r *http.Request) (*http.Response, error) {
		n := int64(0)
		if r.Body != nil {
			n, _ = io.Copy(io.Discard, r.Body)
		}
		arg := r.Header.Get("Dropbox-API-Arg")
		switch {
		case strings.HasSuffix(r.URL.Path, "/start"):
			return driveReply(200, `{"session_id":"s"}`)
		case strings.HasSuffix(r.URL.Path, "/append_v2"):
			if !strings.Contains(arg, fmt.Sprintf(`"offset":%d`, sent)) || n != r.ContentLength || n > 150<<20 {
				t.Error("append", arg, n, r.ContentLength)
			}
			sent += n
			return driveReply(200, "null")
		case strings.HasSuffix(r.URL.Path, "/finish"):
			if !strings.Contains(arg, fmt.Sprintf(`"offset":%d`, size)) || !strings.Contains(arg, `/\u00e4 \ud83d\ude00"`) {
				t.Error("finish", arg)
			}
			return driveReply(200, entry)
		case strings.HasSuffix(r.URL.Path, "/createUploadSession"):
			return driveReply(200, `{"uploadUrl":"https://up.example.com/session"}`)
		case r.URL.Host == "up.example.com":
			if r.Header.Get("Authorization") != "" {
				t.Error("token sent to the upload URL")
			}
			ranges = append(ranges, r.Header.Get("Content-Range"))
			if n != r.ContentLength || n > 60<<20 || sent+n < size && n%(320<<10) != 0 {
				t.Error("chunk", n)
			}
			if sent += n; sent < size {
				return driveReply(202, "{}")
			}
			return driveReply(201, entry)
		}
		calls = append(calls, r.URL.Path)
		return driveReply(500, "")
	})
	reg := &Registry{StagingDir: t.TempDir()}
	for _, inner := range []Connector{
		&dropboxConnector{tokenSrc: src, paths: map[string]dropboxEntry{}},
		&onedriveConnector{driveID: "d", rootItem: "root", tokenSrc: src, paths: map[string]graphItem{}},
	} {
		sent = 0
		o, err := gatewayTree{inner, reg, "acc"}.PutObject(ctx, "ä 😀", io.LimitReader(zeros{}, size), size, "video/mp4")
		if err != nil || sent != size || o.Size != size || len(calls) != 0 {
			t.Fatalf("%T: sent %d, %+v, %v, %v", inner, sent, o, calls, err)
		}
	}
	if first, last := ranges[0], ranges[len(ranges)-1]; first != fmt.Sprintf("bytes 0-%d/%d", onedriveChunk-1, size) || !strings.HasSuffix(last, fmt.Sprintf("-%d/%d", size-1, size)) {
		t.Fatal(ranges)
	}
}

type zeros struct{}

func (zeros) Read(p []byte) (int, error) { clear(p); return len(p), nil }

// An outage must not look like a deleted file or an empty folder.
func TestGatewayCloudOutage(t *testing.T) {
	status, reply := 0, ""
	ctx, src := cloudContext(t, func(r *http.Request) (*http.Response, error) { return driveReply(status, reply) })
	conns := []Connector{
		&dropboxConnector{tokenSrc: src, paths: map[string]dropboxEntry{}},
		&onedriveConnector{driveID: "d", rootItem: "root", tokenSrc: src, paths: map[string]graphItem{}},
		&gdriveConnector{rootFolder: "root", tokenSrc: src, paths: map[string]driveFile{}},
	}
	for _, inner := range conns {
		conn := WithoutVirtualBlobs(gatewayTree{inner, &Registry{}, "acc"})
		for _, status = range []int{429, 500, 503} {
			_, stat := conn.StatObject(ctx, "a")
			_, _, get := conn.GetObject(ctx, "a")
			_, root := conn.ListObjects(ctx, "", "", "", 10)
			_, folder := conn.ListObjects(ctx, "a/", "", "", 10)
			for i, err := range []error{stat, get, root, folder} {
				if err == nil || errors.Is(err, ErrMissing) {
					t.Errorf("%T %d call %d: %v", inner, status, i, err)
				}
			}
		}
	}
	// A folder that does not exist is empty, an account root that is gone is an error.
	status, reply = 409, `{"error_summary":"path/not_found/.."}`
	conn := gatewayTree{conns[0], &Registry{}, "acc"}
	if page, err := conn.ListObjects(ctx, "gone/", "", "", 10); err != nil || len(page.Objects) != 0 {
		t.Fatal(page, err)
	}
	if _, err := conn.ListObjects(ctx, "", "", "", 10); err == nil || errors.Is(err, ErrMissing) {
		t.Fatal(err)
	}
}

func TestPathCacheExpires(t *testing.T) {
	c := &onedriveConnector{paths: map[string]graphItem{}}
	c.expirePaths()
	c.remember("a", graphItem{ID: "1"})
	if c.expirePaths(); len(c.paths) != 1 {
		t.Fatal("expired too early")
	}
	c.pathsAt = time.Now().Add(-pathTTL - time.Second)
	if c.expirePaths(); len(c.paths) != 0 {
		t.Fatal("kept too long")
	}
}
