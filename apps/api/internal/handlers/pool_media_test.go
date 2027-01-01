package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type fakePoolMediaDrive struct {
	mu          sync.Mutex
	base        *poolDrive
	bodies      map[string][]byte
	mimes       map[string]string
	etags       map[string]string
	noDownload  map[string]bool
	noRename    map[string]bool
	noTrash     map[string]bool
	noMove      map[string]bool
	writeErr    error
	writeCalls  int
	lastTrash   string
	lastRange   string
	nextSeq     int
	exportBytes map[string][]byte
	thumbBytes  []byte
	modified    time.Time
	onRange     func(id, rng string)
}

type fakePoolMediaSource struct {
	d  *fakePoolMediaDrive
	id uuid.UUID
}

func (s fakePoolMediaSource) stat(id string) (connectors.PoolMediaItem, error) {
	base := poolDriveSource{s.d.base, s.id}
	pf, u, err := base.get(id)
	if err != nil {
		return connectors.PoolMediaItem{}, err
	}
	if m := s.d.mimes[id]; m != "" {
		pf.MimeType = m
		pf.Folder = m == "application/vnd.google-apps.folder"
		if strings.HasPrefix(m, "application/vnd.google-apps.") && !pf.Folder {
			pf.Size = nil
		}
	} else if pf.Folder {
		pf.MimeType = "application/vnd.google-apps.folder"
	}
	if b, ok := s.d.bodies[id]; ok && !pf.Folder && !strings.HasPrefix(pf.MimeType, "application/vnd.google-apps.") {
		n := int64(len(b))
		pf.Size = &n
	}
	if !s.d.modified.IsZero() {
		pf.ModifiedAt = s.d.modified
	}
	canWrite := pf.OwnedByMe || s.d.base.files[id].access[u.id] == "writer"
	pf.CanDownload = !s.d.noDownload[id]
	return connectors.PoolMediaItem{
		PoolFile:               pf,
		CanRename:              canWrite && !s.d.noRename[id],
		CanTrash:               canWrite && !s.d.noTrash[id],
		CanMoveItemWithinDrive: canWrite && !s.d.noMove[id],
		CanCopy:                true,
	}, nil
}

func (s fakePoolMediaSource) PoolMediaStat(_ context.Context, fileID string) (connectors.PoolMediaItem, error) {
	s.d.mu.Lock()
	defer s.d.mu.Unlock()
	return s.stat(fileID)
}

// ctxReader fails once the request is canceled, as a provider body does.
type ctxReader struct {
	ctx context.Context
	io.Reader
}

func (r ctxReader) Read(p []byte) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	return r.Reader.Read(p)
}

func (s fakePoolMediaSource) PoolMediaDownload(ctx context.Context, fileID, byteRange string) (connectors.PoolMediaDownload, error) {
	s.d.mu.Lock()
	defer s.d.mu.Unlock()
	s.d.lastRange = byteRange
	if s.d.onRange != nil {
		s.d.onRange(fileID, byteRange)
	}
	item, err := s.stat(fileID)
	if err != nil {
		return connectors.PoolMediaDownload{}, err
	}
	if item.Folder {
		return connectors.PoolMediaDownload{}, connectors.ErrInvalidPath
	}
	if !item.CanDownload {
		return connectors.PoolMediaDownload{}, connectors.ErrDenied
	}
	data := s.d.bodies[fileID]
	etag := s.d.etags[fileID]
	if etag == "" {
		etag = `"v1"`
	}
	if byteRange != "" {
		start, end, ok := connectors.MediaRange(byteRange, int64(len(data)))
		if !ok {
			return connectors.PoolMediaDownload{}, connectors.ErrRangeNotSatisfiable
		}
		chunk := data[start : end+1]
		return connectors.PoolMediaDownload{
			Body: io.NopCloser(ctxReader{ctx, bytes.NewReader(chunk)}), File: item, ETag: etag,
			Size: int64(len(chunk)), RangeStart: start, RangeEnd: end, Ranged: true,
		}, nil
	}
	return connectors.PoolMediaDownload{
		Body: io.NopCloser(ctxReader{ctx, bytes.NewReader(data)}), File: item, ETag: etag, Size: int64(len(data)),
	}, nil
}

func (s fakePoolMediaSource) PoolMediaExport(_ context.Context, fileID, mimeType string) (io.ReadCloser, connectors.PoolMediaItem, error) {
	s.d.mu.Lock()
	defer s.d.mu.Unlock()
	item, err := s.stat(fileID)
	if err != nil {
		return nil, connectors.PoolMediaItem{}, err
	}
	if !connectors.PoolGoogleExportMIME(item.MimeType, mimeType) {
		return nil, connectors.PoolMediaItem{}, connectors.ErrNotSupported
	}
	if !item.CanDownload {
		return nil, connectors.PoolMediaItem{}, connectors.ErrDenied
	}
	b := s.d.exportBytes[mimeType]
	if b == nil {
		b = []byte("%PDF-1.4\n%exported")
	}
	return io.NopCloser(bytes.NewReader(b)), item, nil
}

func (s fakePoolMediaSource) PoolMediaThumbnail(_ context.Context, fileID string) (io.ReadCloser, int64, error) {
	s.d.mu.Lock()
	defer s.d.mu.Unlock()
	if _, err := s.stat(fileID); err != nil {
		return nil, 0, err
	}
	return io.NopCloser(bytes.NewReader(s.d.thumbBytes)), int64(len(s.d.thumbBytes)), nil
}

func (s fakePoolMediaSource) nameTaken(parentID, name string) bool {
	for _, f := range s.d.base.files {
		if f.parent == parentID && f.name == name {
			return true
		}
	}
	return false
}

func (s fakePoolMediaSource) PoolMediaNameTaken(_ context.Context, parentID, name string) (bool, error) {
	s.d.mu.Lock()
	defer s.d.mu.Unlock()
	return s.nameTaken(parentID, name), nil
}

func (s fakePoolMediaSource) PoolMediaCreateFolder(_ context.Context, parentID, name string) (connectors.PoolFile, error) {
	s.d.mu.Lock()
	defer s.d.mu.Unlock()
	if s.nameTaken(parentID, name) {
		return connectors.PoolFile{}, connectors.ErrCollision
	}
	s.d.writeCalls++
	if s.d.writeErr != nil {
		return connectors.PoolFile{}, s.d.writeErr
	}
	s.d.nextSeq++
	id := fmt.Sprintf("nf%d", s.d.nextSeq)
	u := s.d.base.users[s.id]
	s.d.base.files[id] = &poolDriveFile{parent: parentID, name: name, owner: u.id, folder: true, access: map[string]string{"owner": "writer", "editor": "writer"}}
	return connectors.PoolFile{ID: id, Name: name, ParentID: parentID, MimeType: "application/vnd.google-apps.folder", Folder: true}, nil
}

func (s fakePoolMediaSource) PoolMediaRename(_ context.Context, expectedParent, fileID, name string) (connectors.PoolFile, error) {
	s.d.mu.Lock()
	defer s.d.mu.Unlock()
	item, err := s.stat(fileID)
	if err != nil {
		return connectors.PoolFile{}, err
	}
	if !item.CanRename {
		return connectors.PoolFile{}, connectors.ErrDenied
	}
	if item.Name != name && s.nameTaken(item.ParentID, name) {
		return connectors.PoolFile{}, connectors.ErrCollision
	}
	s.d.writeCalls++
	if s.d.writeErr != nil {
		return connectors.PoolFile{}, s.d.writeErr
	}
	s.d.base.files[fileID].name = name
	item.Name = name
	return item.PoolFile, nil
}

func (s fakePoolMediaSource) PoolMediaMove(_ context.Context, fileID, fromParentID, toParentID string) (connectors.PoolFile, error) {
	s.d.mu.Lock()
	defer s.d.mu.Unlock()
	item, err := s.stat(fileID)
	if err != nil {
		return connectors.PoolFile{}, err
	}
	if item.ParentID != fromParentID {
		return connectors.PoolFile{}, connectors.ErrMissing
	}
	if !item.CanMoveItemWithinDrive {
		return connectors.PoolFile{}, connectors.ErrDenied
	}
	if s.nameTaken(toParentID, item.Name) {
		return connectors.PoolFile{}, connectors.ErrCollision
	}
	s.d.writeCalls++
	if s.d.writeErr != nil {
		return connectors.PoolFile{}, s.d.writeErr
	}
	s.d.base.files[fileID].parent = toParentID
	item.ParentID = toParentID
	return item.PoolFile, nil
}

func (s fakePoolMediaSource) PoolMediaTrash(_ context.Context, expectedParent, fileID string) error {
	s.d.mu.Lock()
	defer s.d.mu.Unlock()
	item, err := s.stat(fileID)
	if err != nil {
		return err
	}
	if !item.CanTrash {
		return connectors.ErrDenied
	}
	s.d.writeCalls++
	if s.d.writeErr != nil {
		return s.d.writeErr
	}
	s.d.lastTrash = fileID
	delete(s.d.base.files, fileID)
	return nil
}

func setupPoolMediaTest(t *testing.T) (*poolFixture, *fakePoolMediaDrive) {
	f := setupPools(t)
	md := &fakePoolMediaDrive{
		base: f.drive,
		bodies: map[string][]byte{
			"a":    []byte("0123456789abcdef"),
			"html": []byte("<html><script>alert(1)</script></html>"),
			"svg":  []byte(`<svg xmlns="http://www.w3.org/2000/svg"><circle r="5"/></svg>`),
			"svgx": []byte(`<!DOCTYPE svg SYSTEM "http://evil"><svg xmlns="http://www.w3.org/2000/svg"/>`),
			"pngx": []byte("<html>not a png</html>"),
			"pdf":  []byte("%PDF-1.4\nhello"),
			"mp4":  append([]byte{0, 0, 0, 0x18, 'f', 't', 'y', 'p', 'i', 's', 'o', 'm', 0, 0, 0, 0}, bytes.Repeat([]byte{'A'}, 600)...),
			"mp4x": []byte("<html>not video</html>"),
			"ro":   []byte("secret-readonly"),
		},
		mimes: map[string]string{
			"html": "text/html",
			"svg":  "image/svg+xml",
			"svgx": "image/svg+xml",
			"pngx": "image/png",
			"pdf":  "application/pdf",
			"mp4":  "video/mp4",
			"mp4x": "video/mp4",
			"doc":  "application/vnd.google-apps.document",
			"nodl": "text/plain",
		},
		etags:      map[string]string{},
		noDownload: map[string]bool{"nodl": true},
		noRename:   map[string]bool{},
		noTrash:    map[string]bool{},
		noMove:     map[string]bool{},
		thumbBytes: []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"),
	}
	both := map[string]string{"editor": "writer"}
	f.drive.files["html"] = &poolDriveFile{parent: "root1", name: "page.html", owner: "owner", access: both}
	f.drive.files["svg"] = &poolDriveFile{parent: "root1", name: "icon.svg", owner: "owner", access: both}
	f.drive.files["svgx"] = &poolDriveFile{parent: "root1", name: "bad.svg", owner: "owner", access: both}
	f.drive.files["pngx"] = &poolDriveFile{parent: "root1", name: "fake.png", owner: "owner", access: both}
	f.drive.files["pdf"] = &poolDriveFile{parent: "root1", name: "doc.pdf", owner: "owner", access: both}
	f.drive.files["mp4"] = &poolDriveFile{parent: "root1", name: "clip.mp4", owner: "owner", access: both}
	f.drive.files["mp4x"] = &poolDriveFile{parent: "root1", name: "fake.mp4", owner: "owner", access: both}
	f.drive.files["doc"] = &poolDriveFile{parent: "root1", name: "Notes", owner: "owner", access: both}
	f.drive.files["nodl"] = &poolDriveFile{parent: "root1", name: "locked.txt", owner: "owner", access: both}
	f.drive.files["ro"] = &poolDriveFile{parent: "root1", name: "ro.txt", owner: "solo", access: map[string]string{"editor": "reader"}}

	mh := &poolMediaHandler{
		pools: f.h,
		media: func(c poolCheck) (connectors.PoolMediaSource, error) {
			return fakePoolMediaSource{md, c.account.ID}, nil
		},
	}
	const p = "/:wsId/pools/:poolId"
	f.api.Get(p+"/files/:fileId/download", mh.Download)
	f.api.Get(p+"/files/:fileId/preview", mh.Preview)
	f.api.Post(p+"/folders", mh.CreateFolder)
	f.api.Patch(p+"/files/:fileId", mh.Update)
	f.api.Post(p+"/files/:fileId/trash", mh.Trash)
	return f, md
}

func mediaReq(t *testing.T, app *fiber.App, method, path string, body any, headers map[string]string) (*[]byte, int, map[string]string) {
	t.Helper()
	var r io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		r = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, r)
	req.Header.Set("Content-Type", "application/json")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	res, err := app.Test(req, fiber.TestConfig{Timeout: 20 * time.Second})
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	data, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	hdr := map[string]string{}
	for k, vals := range res.Header {
		if len(vals) > 0 {
			hdr[strings.ToLower(k)] = vals[0]
		}
	}
	return &data, res.StatusCode, hdr
}

func TestPoolMediaDownloadPreviewAndSecurity(t *testing.T) {
	f, md := setupPoolMediaTest(t)
	pool := f.create(f.editor)
	base := "/" + f.ws.String() + "/pools/" + pool.ID.String()

	// Authz checks across all 5 endpoints.
	for _, r := range [][2]string{
		{"GET", base + "/files/a/download"},
		{"GET", base + "/files/a/preview"},
		{"POST", base + "/folders"},
		{"PATCH", base + "/files/a"},
		{"POST", base + "/files/a/trash"},
	} {
		if _, st, _ := mediaReq(t, f.api, r[0], r[1], nil, map[string]string{"X-Outsider": "yes"}); st != 403 {
			t.Fatalf("outsider %s %s: got %d", r[0], r[1], st)
		}
	}

	// Full download + Range + 416.
	body, st, hdr := mediaReq(t, f.api, "GET", base+"/files/a/download?folder_id=root1", nil, nil)
	if st != 200 || string(*body) != "0123456789abcdef" || hdr["accept-ranges"] != "bytes" || hdr["x-content-type-options"] != "nosniff" {
		t.Fatalf("download: st=%d body=%q hdr=%+v", st, *body, hdr)
	}
	body, st, hdr = mediaReq(t, f.api, "GET", base+"/files/a/download?folder_id=root1", nil, map[string]string{"Range": "bytes=2-5"})
	if st != 206 || string(*body) != "2345" || hdr["content-range"] != "bytes 2-5/16" {
		t.Fatalf("range: st=%d body=%q hdr=%+v", st, *body, hdr)
	}
	if _, st, hdr = mediaReq(t, f.api, "GET", base+"/files/a/download?folder_id=root1", nil, map[string]string{"Range": "bytes=99-120"}); st != 416 || hdr["content-range"] != "bytes */16" {
		t.Fatalf("bad range: st=%d hdr=%+v", st, hdr)
	}

	// Read-only member CAN download ro.txt even though owner cannot see it.
	f.drive.files["root1"].access = map[string]string{"editor": "reader"}
	body, st, _ = mediaReq(t, f.api, "GET", base+"/files/ro/download?folder_id=root1", nil, nil)
	if st != 200 || string(*body) != "secret-readonly" {
		t.Fatalf("readonly download: st=%d body=%q", st, *body)
	}
	f.drive.files["root1"].access = map[string]string{"editor": "writer"}

	// Active HTML and SVG forced to octet-stream on download.
	for _, id := range []string{"html", "svg"} {
		_, st, hdr = mediaReq(t, f.api, "GET", base+"/files/"+id+"/download?folder_id=root1", nil, nil)
		if st != 200 || hdr["content-type"] != "application/octet-stream" || !strings.HasPrefix(hdr["content-disposition"], "attachment;") {
			t.Fatalf("active download %s: st=%d hdr=%+v", id, st, hdr)
		}
	}

	// Native Google export download & disallowed format.
	body, st, hdr = mediaReq(t, f.api, "GET", base+"/files/doc/download?folder_id=root1&format=docx", nil, nil)
	if st != 200 || !strings.Contains(hdr["content-disposition"], "Notes.docx") || hdr["accept-ranges"] != "" {
		t.Fatalf("export docx: st=%d hdr=%+v body=%q", st, hdr, *body)
	}
	if _, st, _ = mediaReq(t, f.api, "GET", base+"/files/doc/download?folder_id=root1&format=html", nil, nil); st != 400 {
		t.Fatalf("export html: got %d", st)
	}

	// canDownload=false rejected; moved item rejected on wrong folder_id.
	if _, st, _ = mediaReq(t, f.api, "GET", base+"/files/nodl/download?folder_id=root1", nil, nil); st != 403 {
		t.Fatalf("nodl: got %d", st)
	}
	if _, st, _ = mediaReq(t, f.api, "GET", base+"/files/a/download?folder_id=sub", nil, nil); st != 404 {
		t.Fatalf("moved mismatch: got %d", st)
	}
	// Folder download rejected.
	if _, st, _ = mediaReq(t, f.api, "GET", base+"/files/sub/download?folder_id=root1", nil, nil); st != 400 {
		t.Fatalf("folder dl: got %d", st)
	}

	// Preview checks: PDF, HTML->text/plain, SVG->octet-stream, SVG directive->415, spoofed PNG->415, native->PDF, thumbnail.
	_, st, hdr = mediaReq(t, f.api, "GET", base+"/files/pdf/preview?folder_id=root1", nil, nil)
	if st != 200 || hdr["content-type"] != "application/pdf" || hdr["content-security-policy"] != "default-src 'none'; sandbox" {
		t.Fatalf("pdf preview: st=%d hdr=%+v", st, hdr)
	}
	_, st, hdr = mediaReq(t, f.api, "GET", base+"/files/html/preview?folder_id=root1", nil, nil)
	if st != 200 || !strings.HasPrefix(hdr["content-type"], "text/plain") || !strings.HasPrefix(hdr["content-disposition"], "attachment;") {
		t.Fatalf("html preview: st=%d hdr=%+v", st, hdr)
	}
	_, st, hdr = mediaReq(t, f.api, "GET", base+"/files/svg/preview?folder_id=root1", nil, nil)
	if st != 200 || hdr["content-type"] != "application/octet-stream" {
		t.Fatalf("svg preview: st=%d hdr=%+v", st, hdr)
	}
	if _, st, _ = mediaReq(t, f.api, "GET", base+"/files/svgx/preview?folder_id=root1", nil, nil); st != 415 {
		t.Fatalf("svg directive preview: got %d", st)
	}
	if _, st, _ = mediaReq(t, f.api, "GET", base+"/files/pngx/preview?folder_id=root1", nil, nil); st != 415 {
		t.Fatalf("spoofed png preview: got %d", st)
	}
	_, st, hdr = mediaReq(t, f.api, "GET", base+"/files/doc/preview?folder_id=root1", nil, nil)
	if st != 200 || hdr["content-type"] != "application/pdf" {
		t.Fatalf("native preview: st=%d hdr=%+v", st, hdr)
	}
	_, st, hdr = mediaReq(t, f.api, "GET", base+"/files/doc/preview?folder_id=root1&thumbnail=true", nil, nil)
	if st != 200 || hdr["content-type"] != "image/png" {
		t.Fatalf("thumbnail preview: st=%d hdr=%+v", st, hdr)
	}

	// Streaming video range seek & conflict on ETag change & spoofed MP4 -> 415.
	_, st, hdr = mediaReq(t, f.api, "GET", base+"/files/mp4/preview?folder_id=root1&stream=true", nil, map[string]string{"Range": "bytes=520-530"})
	if st != 206 || hdr["content-type"] != "video/mp4" || hdr["content-range"] != "bytes 520-530/616" {
		t.Fatalf("stream range: st=%d hdr=%+v", st, hdr)
	}
	md.onRange = func(id, rng string) {
		if id == "mp4" && rng == "bytes=520-530" {
			md.etags["mp4"] = `"v2"`
		}
	}
	if _, st, _ = mediaReq(t, f.api, "GET", base+"/files/mp4/preview?folder_id=root1&stream=true", nil, map[string]string{"Range": "bytes=520-530"}); st != 409 {
		t.Fatalf("etag conflict: got %d", st)
	}
	md.onRange = nil
	if _, st, _ = mediaReq(t, f.api, "GET", base+"/files/mp4x/preview?folder_id=root1&stream=true", nil, nil); st != 415 {
		t.Fatalf("spoofed mp4: got %d", st)
	}
}
