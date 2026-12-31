package handlers

import (
	"strings"
	"testing"
	"time"
)

func TestPoolMediaHeaderCachePostgres(t *testing.T) {
	for name, change := range map[string]func(*fakePoolMediaDrive){
		"etag":     func(d *fakePoolMediaDrive) { d.etags["mp4"] = `"v2"` },
		"grown":    func(d *fakePoolMediaDrive) { d.bodies["mp4"] = append(d.bodies["mp4"], 'B') },
		"shrunk":   func(d *fakePoolMediaDrive) { d.bodies["mp4"] = d.bodies["mp4"][:521] },
		"modified": func(d *fakePoolMediaDrive) { d.modified = time.Unix(9, 0) },
	} {
		t.Run(name, func(t *testing.T) {
			f, md := setupPoolMediaTest(t)
			pool := f.create(f.editor)
			target := "/" + f.ws.String() + "/pools/" + pool.ID.String() + "/files/mp4/preview?folder_id=root1&stream=true"
			var upstream []string
			md.onRange = func(_, rng string) { upstream = append(upstream, rng) }
			expect := func(rng string, status int, want ...string) {
				t.Helper()
				upstream = nil
				_, st, hdr := mediaReq(t, f.api, "GET", target, nil, map[string]string{"Range": rng})
				if st != status || strings.Join(upstream, ",") != strings.Join(want, ",") {
					t.Fatalf("%s: got %d, upstream %q", rng, st, upstream)
				}
				if st == 206 && hdr["content-type"] != "video/mp4" {
					t.Fatal(hdr)
				}
			}
			expect("bytes=520-530", 206, "bytes=0-511", "bytes=520-530")
			expect("bytes=540-550", 206, "bytes=540-550")
			expect("bytes=0-1", 206, "bytes=0-1")

			// A warm entry never replaces the access check.
			upstream = nil
			if _, st, _ := mediaReq(t, f.api, "GET", target, nil, map[string]string{"Range": "bytes=540-550", "X-Outsider": "yes"}); st != 403 || upstream != nil {
				t.Fatal("outsider", st, upstream)
			}
			md.noDownload["mp4"] = true
			expect("bytes=540-550", 403)
			md.noDownload["mp4"] = false

			change(md)
			expect("bytes=540-550", 409, "bytes=540-550")
			expect("bytes=512-515", 206, "bytes=0-511", "bytes=512-515")
		})
	}
}
