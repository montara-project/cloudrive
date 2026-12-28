package connectors

import (
	"cmp"
	"crypto/md5"
	"encoding/base64"
	"encoding/hex"
	"encoding/xml"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

type fakeVersion struct {
	id, etag string
	data     []byte
	marker   bool
	header   http.Header
	modified time.Time
}
type fakeMultipart struct {
	key    string
	header http.Header
	parts  map[int][]byte
}

// fakeS3 stores versions like a real bucket. With versioned off, a second
// write destroys the first, which is the damage these tests must rule out.
type fakeS3 struct {
	sync.Mutex
	t                      *testing.T
	versioned, conditional bool
	objects                map[string][]fakeVersion // newest first
	uploads                map[string]*fakeMultipart
	seq                    int
	lost                   int // replaced without a version
	hook                   func(w http.ResponseWriter, r *http.Request) bool
	after                  func(r *http.Request) bool
}

func newFakeS3(t *testing.T, b2 bool) (*fakeS3, *s3Connector) {
	f := &fakeS3{t: t, versioned: true, conditional: !b2, objects: map[string][]fakeVersion{}, uploads: map[string]*fakeMultipart{}}
	server := httptest.NewServer(http.HandlerFunc(f.serve))
	t.Cleanup(server.Close)
	c := b2TestClient(t, strings.TrimPrefix(server.URL, "http://"), false)
	c.rootPrefix = "root/"
	if !b2 {
		c.b2Drive = nil
	}
	return f, c
}

func (f *fakeS3) put(key string, data []byte, h http.Header) *fakeVersion {
	sum := md5.Sum(data)
	f.seq++
	v := fakeVersion{id: fmt.Sprint("v", f.seq), etag: hex.EncodeToString(sum[:]), data: data, header: h, modified: time.Now().UTC().Truncate(time.Millisecond)}
	if !f.versioned {
		if len(f.objects[key]) > 0 && !strings.Contains(key, ".cloudrive-check-") {
			f.lost++
		}
		v.id = "null"
		f.objects[key] = nil
	}
	f.objects[key] = append([]fakeVersion{v}, f.objects[key]...)
	return &f.objects[key][0]
}

func (f *fakeS3) current(key string) *fakeVersion {
	if v := f.objects[key]; len(v) > 0 && !v[0].marker {
		return &v[0]
	}
	return nil
}

func fakeS3Error(w http.ResponseWriter, status int, code string) {
	w.WriteHeader(status)
	fmt.Fprintf(w, `<Error><Code>%s</Code><RequestId>request</RequestId></Error>`, code)
}

func (f *fakeS3) serve(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Amz-Request-Id", "request")
	f.Lock()
	hook, after := f.hook, f.after
	f.Unlock()
	if hook != nil && hook(w, r) {
		return
	}
	rec := httptest.NewRecorder()
	f.Lock()
	f.handle(rec, r)
	f.Unlock()
	if after != nil && after(r) {
		conn, _, _ := w.(http.Hijacker).Hijack()
		conn.Close()
		return
	}
	for k, v := range rec.Header() {
		w.Header()[k] = v
	}
	if r.Method == "HEAD" && rec.Code != 200 {
		w.WriteHeader(rec.Code)
		return
	}
	w.WriteHeader(rec.Code)
	w.Write(rec.Body.Bytes())
}

func (f *fakeS3) handle(w *httptest.ResponseRecorder, r *http.Request) {
	q := r.URL.Query()
	key := strings.TrimPrefix(r.URL.Path, "/bucket/")
	body, _ := io.ReadAll(r.Body)
	if want := r.Header.Get("Content-Md5"); want != "" {
		sum := md5.Sum(body)
		if want != base64.StdEncoding.EncodeToString(sum[:]) {
			fakeS3Error(w, 400, "BadDigest")
			return
		}
	}
	occupied := func() bool {
		if r.Header.Get("If-None-Match") == "" {
			return false
		}
		if !f.conditional && f.versioned {
			f.t.Error("B2 does not document If-None-Match")
		}
		return f.conditional && f.current(key) != nil
	}
	switch {
	case r.Method == "POST" && q.Has("delete"):
		var in struct {
			Objects []struct{ Key, VersionId string } `xml:"Object"`
		}
		if xml.Unmarshal(body, &in) != nil || len(in.Objects) != 1 || in.Objects[0].VersionId != "" || !f.versioned {
			f.t.Error("expected one reversible hide")
			fakeS3Error(w, 400, "InvalidRequest")
			return
		}
		k := in.Objects[0].Key
		f.seq++
		id := fmt.Sprint("v", f.seq)
		f.objects[k] = append([]fakeVersion{{id: id, marker: true, modified: time.Now().UTC()}}, f.objects[k]...)
		fmt.Fprintf(w, "<DeleteResult><Deleted><Key>%s</Key><DeleteMarker>true</DeleteMarker><DeleteMarkerVersionId>%s</DeleteMarkerVersionId></Deleted></DeleteResult>", k, id)
	case q.Has("versioning"):
		status := ""
		if f.versioned {
			status = "<Status>Enabled</Status>"
		}
		fmt.Fprintf(w, "<VersioningConfiguration>%s</VersioningConfiguration>", status)
	case q.Has("versions"):
		fmt.Fprint(w, "<ListVersionsResult><IsTruncated>false</IsTruncated>")
		for _, k := range f.keys(q.Get("prefix")) {
			for i, v := range f.objects[k] {
				tag := "Version"
				if v.marker {
					tag = "DeleteMarker"
				}
				fmt.Fprintf(w, "<%s><Key>%s</Key><VersionId>%s</VersionId><IsLatest>%t</IsLatest><LastModified>%s</LastModified></%s>", tag, k, v.id, i == 0, v.modified.Format(time.RFC3339Nano), tag)
			}
		}
		fmt.Fprint(w, "</ListVersionsResult>")
	case q.Get("list-type") == "2":
		f.list(w, q.Get("prefix"), q.Get("delimiter"), q.Get("max-keys"))
	case r.Method == "POST" && q.Has("uploads"):
		f.seq++
		id := fmt.Sprint("up", f.seq)
		f.uploads[id] = &fakeMultipart{key: key, header: r.Header.Clone(), parts: map[int][]byte{}}
		fmt.Fprintf(w, "<InitiateMultipartUploadResult><Bucket>bucket</Bucket><Key>%s</Key><UploadId>%s</UploadId></InitiateMultipartUploadResult>", key, id)
	case q.Has("uploadId"):
		f.multipart(w, r, key, q.Get("uploadId"), q.Get("partNumber"), body, occupied)
	case r.Method == "PUT":
		if occupied() {
			fakeS3Error(w, 412, "PreconditionFailed")
			return
		}
		v := f.put(key, body, r.Header.Clone())
		w.Header().Set("ETag", `"`+v.etag+`"`)
	case r.Method == "DELETE":
		if id := q.Get("versionId"); id != "" {
			f.objects[key] = slices.DeleteFunc(f.objects[key], func(v fakeVersion) bool { return v.id == id })
		} else if m := r.Header.Get("If-Match"); m != "" && (f.current(key) == nil || m != `"`+f.current(key).etag+`"`) {
			fakeS3Error(w, 412, "PreconditionFailed")
			return
		} else if f.versioned {
			f.seq++
			id := fmt.Sprint("v", f.seq)
			f.objects[key] = append([]fakeVersion{{id: id, marker: true, modified: time.Now().UTC()}}, f.objects[key]...)
			w.Header().Set("X-Amz-Delete-Marker", "true")
			w.Header().Set("X-Amz-Version-Id", id)
		} else {
			delete(f.objects, key)
		}
		w.WriteHeader(204)
	default:
		f.read(w, r, key)
	}
}

func (f *fakeS3) read(w *httptest.ResponseRecorder, r *http.Request, key string) {
	v := f.current(key)
	if v == nil {
		fakeS3Error(w, 404, "NoSuchKey")
		return
	}
	if m := r.Header.Get("If-Match"); m != "" && m != `"`+v.etag+`"` {
		fakeS3Error(w, 412, "PreconditionFailed")
		return
	}
	for k, h := range v.header {
		if strings.HasPrefix(k, "X-Amz-Meta-") || k == "Content-Type" || k == "Content-Encoding" || k == "Cache-Control" {
			w.Header()[k] = h
		}
	}
	w.Header().Set("ETag", `"`+v.etag+`"`)
	w.Header().Set("Last-Modified", v.modified.Format(http.TimeFormat))
	w.Header().Set("X-Amz-Version-Id", v.id)
	data := v.data
	if h := r.Header.Get("Range"); h != "" && r.Method == "GET" {
		var start int
		fmt.Sscanf(h, "bytes=%d-", &start)
		w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, len(data)-1, len(data)))
		data = data[start:]
		w.Header().Set("Content-Length", strconv.Itoa(len(data)))
		w.WriteHeader(206)
	} else {
		w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	}
	if r.Method == "GET" {
		w.Write(data)
	}
}

func (f *fakeS3) multipart(w *httptest.ResponseRecorder, r *http.Request, key, id, number string, body []byte, occupied func() bool) {
	u := f.uploads[id]
	if u == nil || u.key != key {
		fakeS3Error(w, 404, "NoSuchUpload")
		return
	}
	n, _ := strconv.Atoi(number)
	switch r.Method {
	case "PUT":
		u.parts[n] = body
		sum := md5.Sum(body)
		w.Header().Set("ETag", `"`+hex.EncodeToString(sum[:])+`"`)
	case "GET":
		fmt.Fprint(w, "<ListPartsResult><IsTruncated>false</IsTruncated>")
		for i := 1; i <= 10000; i++ {
			if p, ok := u.parts[i]; ok {
				sum := md5.Sum(p)
				fmt.Fprintf(w, "<Part><PartNumber>%d</PartNumber><ETag>&quot;%x&quot;</ETag><Size>%d</Size></Part>", i, sum, len(p))
			}
		}
		fmt.Fprint(w, "</ListPartsResult>")
	case "DELETE":
		delete(f.uploads, id)
		w.WriteHeader(204)
	case "POST":
		var in struct {
			Part []struct {
				PartNumber int
				ETag       string
			}
		}
		if xml.Unmarshal(body, &in) != nil || occupied() {
			fakeS3Error(w, 412, "PreconditionFailed")
			return
		}
		var data, sums []byte
		for i, p := range in.Part {
			sum := md5.Sum(u.parts[p.PartNumber])
			if p.PartNumber != i+1 || strings.Trim(p.ETag, `"`) != hex.EncodeToString(sum[:]) {
				fakeS3Error(w, 400, "InvalidPart")
				return
			}
			data, sums = append(data, u.parts[p.PartNumber]...), append(sums, sum[:]...)
		}
		v := f.put(key, data, u.header)
		v.etag = fmt.Sprintf("%x-%d", md5.Sum(sums), len(in.Part))
		delete(f.uploads, id)
		fmt.Fprintf(w, "<CompleteMultipartUploadResult><Bucket>bucket</Bucket><Key>%s</Key><ETag>&quot;%s&quot;</ETag></CompleteMultipartUploadResult>", key, v.etag)
	}
}

func (f *fakeS3) keys(prefix string) (out []string) {
	for k := range f.objects {
		if strings.HasPrefix(k, prefix) {
			out = append(out, k)
		}
	}
	slices.SortFunc(out, cmp.Compare[string])
	return out
}

func (f *fakeS3) list(w io.Writer, prefix, delimiter, limit string) {
	left, _ := strconv.Atoi(limit)
	seen := map[string]bool{}
	fmt.Fprint(w, "<ListBucketResult><IsTruncated>false</IsTruncated>")
	for _, k := range f.keys(prefix) {
		v := f.current(k)
		if v == nil || left == 0 {
			continue
		}
		if i := strings.Index(k[len(prefix):], "/"); delimiter != "" && i >= 0 {
			if p := k[:len(prefix)+i+1]; !seen[p] {
				seen[p] = true
				left--
				fmt.Fprintf(w, "<CommonPrefixes><Prefix>%s</Prefix></CommonPrefixes>", p)
			}
			continue
		}
		left--
		fmt.Fprintf(w, "<Contents><Key>%s</Key><Size>%d</Size><ETag>&quot;%s&quot;</ETag><LastModified>%s</LastModified></Contents>", k, len(v.data), v.etag, v.modified.Format(time.RFC3339Nano))
	}
	fmt.Fprint(w, "</ListBucketResult>")
}
