package connectors

import (
	"bytes"
	"context"
	"crypto/md5"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"testing"
)

type fakeDriveFile struct {
	ID, Name, Mime, Parent string
	Data                   []byte
	Trashed, Foreign       bool
	NoDownload             bool
	Props                  map[string]string
	Perms                  []map[string]string
	Revision               int
	Modified               string
}

type fakeUpload struct {
	meta map[string]any
	mime string
	size int64
	data []byte
}

// fakeDrive keeps Google's rules that matter here: equal names are allowed, a
// reserved ID works once, and a session answers with its stored offset.
type fakeDrive struct {
	sync.Mutex
	t        *testing.T
	files    map[string]*fakeDriveFile
	uploads  map[string]*fakeUpload
	seq      int
	received int64
	hook     func(r *http.Request) *http.Response // before the request is handled
	after    func(r *http.Request) bool           // true loses the answer
}

func newFakeDrive(t *testing.T, root string) (*fakeDrive, context.Context, *gdriveConnector) {
	d := &fakeDrive{t: t, files: map[string]*fakeDriveFile{}, uploads: map[string]*fakeUpload{}}
	d.files[root] = &fakeDriveFile{ID: root, Name: "My Drive", Mime: folderMime, Parent: "above"}
	d.files["above"] = &fakeDriveFile{ID: "above", Name: "Above", Mime: folderMime}
	ctx, c := metadataTest(root, d.serve)
	return d, ctx, c
}

func (d *fakeDrive) add(id, parent, name, mime, data string) *fakeDriveFile {
	f := &fakeDriveFile{ID: id, Name: name, Mime: mime, Parent: parent, Data: []byte(data), Revision: 1, Modified: "2024-01-02T03:04:05Z"}
	d.files[id] = f
	return f
}

func (d *fakeDrive) named(name string) (out []*fakeDriveFile) {
	for _, f := range d.files {
		if f.Name == name && !f.Trashed {
			out = append(out, f)
		}
	}
	return out
}

func (f *fakeDriveFile) view() map[string]any {
	folder := f.Mime == folderMime
	v := map[string]any{"id": f.ID, "name": f.Name, "mimeType": f.Mime, "trashed": f.Trashed, "ownedByMe": !f.Foreign, "shared": len(f.Perms) > 1, "appProperties": f.Props,
		"capabilities": map[string]bool{"canDownload": !f.NoDownload, "canCopy": !f.NoDownload, "canTrash": !f.Foreign, "canUntrash": !f.Foreign, "canAddChildren": folder, "canListChildren": folder}}
	ids := []string{}
	for _, p := range f.Perms {
		ids = append([]string{p["id"]}, ids...) // Google promises no order
	}
	v["permissionIds"] = ids
	if f.Parent != "" {
		v["parents"] = []string{f.Parent}
	}
	if f.Modified != "" {
		v["modifiedTime"] = f.Modified
	}
	if !strings.HasPrefix(f.Mime, "application/vnd.google-apps.") {
		sum := md5.Sum(f.Data)
		v["size"], v["md5Checksum"], v["headRevisionId"] = strconv.Itoa(len(f.Data)), hex.EncodeToString(sum[:]), fmt.Sprint("r", f.Revision)
	}
	return v
}

func fakeJSON(v any) (*http.Response, error) {
	raw, _ := json.Marshal(v)
	return driveReply(200, string(raw))
}

var fakeQuery = regexp.MustCompile(`^(?:name = '((?:[^'\\]|\\.)*)' and )?'([^']+)' in parents and trashed = false$`)

func (d *fakeDrive) serve(r *http.Request) (*http.Response, error) {
	d.Lock()
	hook, after := d.hook, d.after
	d.Unlock()
	if hook != nil {
		if resp := hook(r); resp != nil {
			return resp, nil
		}
	}
	d.Lock()
	defer d.Unlock()
	resp, err := d.handle(r)
	if err == nil && after != nil && after(r) {
		return nil, io.ErrUnexpectedEOF
	}
	return resp, err
}

func (d *fakeDrive) create(meta map[string]any, mime string, data []byte) *fakeDriveFile {
	props := map[string]string{}
	if p, ok := meta["appProperties"].(map[string]any); ok {
		for k, v := range p {
			props[k] = v.(string)
		}
	}
	f := d.add(meta["id"].(string), meta["parents"].([]any)[0].(string), meta["name"].(string), mime, string(data))
	f.Props = props
	if v, ok := meta["modifiedTime"].(string); ok {
		f.Modified = v
	}
	return f
}

func (d *fakeDrive) handle(r *http.Request) (*http.Response, error) {
	q, path := r.URL.Query(), r.URL.Path
	if path == googleUploadPath {
		return d.upload(r)
	}
	id, ok := strings.CutPrefix(path, "/drive/v3/files")
	if !ok {
		d.t.Errorf("unexpected request %s", path)
		return driveReply(500, "")
	}
	id = strings.TrimPrefix(id, "/")
	if id == "generateIds" {
		d.seq++
		return fakeJSON(map[string]any{"ids": []string{fmt.Sprint("gen", d.seq)}})
	}
	if id == "" && r.Method == "POST" {
		var meta map[string]any
		json.NewDecoder(r.Body).Decode(&meta)
		if d.files[meta["id"].(string)] != nil {
			return driveReply(409, "")
		}
		return fakeJSON(d.create(meta, meta["mimeType"].(string), nil).view())
	}
	if id == "" {
		m := fakeQuery.FindStringSubmatch(q.Get("q"))
		if m == nil {
			d.t.Errorf("unexpected query %q", q.Get("q"))
			return driveReply(400, "")
		}
		files := []any{}
		for _, f := range d.files {
			if f.Parent == m[2] && !f.Trashed && (m[1] == "" || driveQuote(f.Name) == "'"+m[1]+"'") {
				files = append(files, f.view())
			}
		}
		return fakeJSON(map[string]any{"files": files})
	}
	id, perms := strings.CutSuffix(id, "/permissions")
	f := d.files[id]
	if f == nil {
		return driveReply(404, "")
	}
	switch {
	case perms:
		return fakeJSON(map[string]any{"permissions": f.Perms})
	case r.Method == "PATCH":
		var body map[string]any
		json.NewDecoder(r.Body).Decode(&body)
		trashed, ok := body["trashed"].(bool)
		if len(body) != 1 || !ok || f.Foreign {
			d.t.Errorf("unsafe change %v", body)
		}
		f.Trashed = trashed
		return driveReply(200, "{}")
	case r.Method != "GET":
		d.t.Errorf("unexpected method %s", r.Method)
		return driveReply(500, "")
	case q.Get("alt") == "media":
		start := 0
		if v := r.Header.Get("Range"); v != "" {
			fmt.Sscanf(v, "bytes=%d-", &start)
			return &http.Response{StatusCode: 206, Header: http.Header{"Content-Range": {fmt.Sprintf("bytes %d-%d/%d", start, len(f.Data)-1, len(f.Data))}}, Body: io.NopCloser(bytes.NewReader(f.Data[start:]))}, nil
		}
		return &http.Response{StatusCode: 200, Header: http.Header{}, Body: io.NopCloser(bytes.NewReader(f.Data))}, nil
	}
	return fakeJSON(f.view())
}

func (d *fakeDrive) upload(r *http.Request) (*http.Response, error) {
	if r.Method == "POST" {
		var meta map[string]any
		json.NewDecoder(r.Body).Decode(&meta)
		if d.files[meta["id"].(string)] != nil {
			return driveReply(409, "")
		}
		size, _ := strconv.ParseInt(r.Header.Get("X-Upload-Content-Length"), 10, 64)
		d.seq++
		id := fmt.Sprint("session", d.seq)
		d.uploads[id] = &fakeUpload{meta: meta, mime: r.Header.Get("X-Upload-Content-Type"), size: size}
		return &http.Response{StatusCode: 200, Header: http.Header{"Location": {"https://www.googleapis.com" + googleUploadPath + "?uploadType=resumable&upload_id=" + id}}, Body: http.NoBody}, nil
	}
	id := r.URL.Query().Get("upload_id")
	u := d.uploads[id]
	if u == nil {
		return driveReply(404, "")
	}
	if r.Method == "DELETE" {
		delete(d.uploads, id)
		return driveReply(499, "")
	}
	body, _ := io.ReadAll(r.Body)
	var from, to, total int64
	if n, _ := fmt.Sscanf(r.Header.Get("Content-Range"), "bytes %d-%d/%d", &from, &to, &total); n == 3 {
		if from != int64(len(u.data)) || to-from+1 != int64(len(body)) || total != u.size {
			d.t.Errorf("bad chunk %s at %d", r.Header.Get("Content-Range"), len(u.data))
			return driveReply(400, "")
		}
		u.data = append(u.data, body...)
		d.received += int64(len(body))
	}
	if int64(len(u.data)) == u.size {
		fid := u.meta["id"].(string)
		if d.files[fid] == nil {
			d.create(u.meta, u.mime, u.data)
		}
		return driveReply(200, "{}")
	}
	h := http.Header{}
	if len(u.data) > 0 {
		h.Set("Range", fmt.Sprintf("bytes=0-%d", len(u.data)-1))
	}
	return &http.Response{StatusCode: 308, Header: h, Body: http.NoBody}, nil
}
