package handlers

import (
	"bytes"
	"context"
	"encoding/binary"
	"fmt"
	"hash/crc32"
	"image"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// Exercise Fiber query decoding and the actual MinIO GET used by both B2
// and S3-compatible accounts without contacting an external provider.
func TestS3RasterPreview(t *testing.T) {
	var p, j bytes.Buffer
	img := image.NewRGBA(image.Rect(0, 0, 32, 32))
	if err := png.Encode(&p, img); err != nil {
		t.Fatal(err)
	}
	if err := jpeg.Encode(&j, img, nil); err != nil {
		t.Fatal(err)
	}
	// Insert a private ancillary chunk before IEND to match the reported size.
	pad := make([]byte, 187*1024-p.Len())
	binary.BigEndian.PutUint32(pad, uint32(len(pad)-12))
	copy(pad[4:], "paDd")
	binary.BigEndian.PutUint32(pad[len(pad)-4:], crc32.ChecksumIEEE(pad[4:len(pad)-4]))
	data := bytes.Join([][]byte{p.Bytes()[:p.Len()-12], pad, p.Bytes()[p.Len()-12:]}, nil)
	if _, err := png.Decode(bytes.NewReader(data)); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, mime, want string
		body             []byte
		status           int
	}{
		{"missing MIME", "", "image/png", data, 200},
		{"generic MIME", "application/octet-stream", "image/png", data, 200},
		{"renamed JPEG", "image/png", "image/jpeg", j.Bytes(), 200},
		{"HTML", "image/png", "", []byte("<html>"), 415},
		{"chunk framing", "", "", append([]byte("10;chunk-signature=bad\r\n"), data...), 415},
		{"offset", "", "", data[512:], 415},
	} {
		t.Run(tc.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != "GET" || r.URL.EscapedPath() != "/bucket/3D%20owl.png" || r.Header.Get("Range") != "" {
					t.Errorf("unexpected request %s %s %q", r.Method, r.URL, r.Header.Get("Range"))
				}
				w.Header().Set("Last-Modified", "Mon, 02 Jan 2006 15:04:05 GMT")
				w.Header().Set("ETag", `"fixture"`)
				w.Header().Set("Content-Length", fmt.Sprint(len(tc.body)))
				w.Header()["Content-Type"] = nil
				if tc.mime != "" {
					w.Header().Set("Content-Type", tc.mime)
				}
				w.Write(tc.body)
			}))
			defer server.Close()
			reg := connectors.Registry{AllowPrivateEndpoints: true, Credentials: func(context.Context, uuid.UUID) ([]byte, error) {
				return fmt.Appendf(nil, `{"endpoint":%q,"bucket":"bucket","access_key_id":"test","secret_access_key":"test","secure":false,"region":"us-west-004"}`, strings.TrimPrefix(server.URL, "http://")), nil
			}}
			conn, err := reg.For(t.Context(), connectors.AccountInput{}, "s3_compatible", "backblaze_b2")
			if err != nil {
				t.Fatal(err)
			}
			app := fiber.New()
			app.Get("/", func(c fiber.Ctx) error { return executeDrive(c, conn.(connectors.DriveEditor), "download") })
			req := httptest.NewRequest("GET", "/?key=3D+owl.png&preview=true", nil)
			req.Header.Set("Range", "bytes=512-")
			res, err := app.Test(req)
			if err != nil {
				t.Fatal(err)
			}
			defer res.Body.Close()
			got, err := io.ReadAll(res.Body)
			if err != nil || res.StatusCode != tc.status || tc.status == 200 && (!bytes.Equal(got, tc.body) || res.Header.Get("Content-Type") != tc.want) {
				t.Fatal(err, res.StatusCode, res.Header, len(got))
			}
		})
	}
}
