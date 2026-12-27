package handlers

import (
	"bufio"
	"bytes"
	"context"
	"encoding/xml"
	"fmt"
	"io"
	"mime"
	"net/http"
	"path"
	"strings"
	"unicode/utf8"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
)

const maxDrivePreview = 32 << 20

func extension(name string) string { return strings.ToLower(strings.TrimPrefix(path.Ext(name), ".")) }
func in(group, ext string) bool {
	return ext != "" && !strings.ContainsAny(ext, " \t\n") && strings.Contains(" "+group+" ", " "+ext+" ")
}
func mediaExtension(name string) bool {
	return in("mp4 webm mov m4v mp3 wav ogg oga ogv m4a flac opus", extension(name))
}
func mediaType(ext string, b []byte) string {
	detected := http.DetectContentType(b)
	switch ext {
	case "webm":
		if detected == "video/webm" {
			return detected
		}
	case "wav":
		if detected == "audio/wave" || detected == "audio/wav" {
			return "audio/wav"
		}
	case "ogg", "oga", "ogv", "opus":
		if bytes.HasPrefix(b, []byte("OggS\x00")) {
			if ext == "ogv" {
				return "video/ogg"
			}
			return "audio/ogg"
		}
	case "mp3":
		if detected == "audio/mpeg" || len(b) > 3 && b[0] == 255 && b[1]&0xe6 == 0xe2 {
			return "audio/mpeg"
		}
	case "flac":
		if bytes.HasPrefix(b, []byte("fLaC")) {
			return "audio/flac"
		}
	case "mp4", "m4v", "mov", "m4a":
		if len(b) >= 12 && string(b[4:8]) == "ftyp" {
			brand := string(b[8:12])
			if brand == "qt  " && ext == "mov" {
				return "video/quicktime"
			}
			if detected == "video/mp4" || in("isom iso2 iso4 iso5 iso6 avc1 M4A M4V dash", strings.TrimSpace(brand)) {
				if ext == "m4a" {
					return "audio/mp4"
				}
				return "video/mp4"
			}
		}
	}
	return ""
}

// Validate the beginning even when a seek asks only for bytes in the middle.
func sendMedia(c fiber.Ctx, ctx context.Context, s *driveStream, editor connectors.DriveEditor, op connectors.DriveOperation) error {
	fail := func(status int) error { s.Close(); return c.SendStatus(status) }
	value := c.Get("Range")
	if value != "" {
		op.Range = "bytes=0-511"
	}
	body, obj, err := editor.Drive(ctx, op)
	if err != nil {
		s.Close()
		return driveError(err)
	}
	s.body = body
	reader := bufio.NewReader(body)
	head, err := reader.Peek(512)
	if err != nil && err != io.EOF {
		return fail(502)
	}
	kind := mediaType(extension(op.Key), head)
	if kind == "" {
		return fail(415)
	}
	s.Reader = reader
	length := obj.Size
	c.Set("Accept-Ranges", "bytes")
	if value != "" {
		start, end, ok := connectors.MediaRange(value, obj.Size)
		if !ok {
			c.Set("Content-Range", fmt.Sprintf("bytes */%d", obj.Size))
			return fail(416)
		}
		length = end - start + 1
		if start != 0 || end >= 512 {
			body.Close()
			s.body = nil
			op.Range = value
			op.ID = obj.ID
			part, actual, err := editor.Drive(ctx, op)
			if err != nil {
				s.Close()
				return driveError(err)
			}
			s.Reader, s.body = part, part
			if actual.Size != obj.Size || actual.ID != obj.ID || actual.ETag != obj.ETag {
				return fail(409)
			}
		}
		c.Status(206)
		c.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, obj.Size))
	}
	if length >= 0 {
		s.Reader = io.LimitReader(s.Reader, length)
	}
	c.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": path.Base(op.Key)}))
	c.Set("Content-Type", kind)
	return c.SendStream(s, int(length))
}

func previewType(ext string, b []byte, thumb bool) (string, int64) {
	detected := http.DetectContentType(b)
	if thumb {
		if in("image/png image/jpeg image/gif image/webp", detected) {
			return detected, 2 << 20
		}
		return "", 0
	}
	if ext == "pdf" && detected == "application/pdf" {
		return detected, maxDrivePreview
	}
	if expected := map[string]string{"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "gif": "image/gif", "webp": "image/webp", "bmp": "image/bmp", "ico": "image/x-icon"}[ext]; expected == detected {
		return detected, 24 << 20
	}
	if ext == "avif" && len(b) >= 12 && (string(b[4:12]) == "ftypavif" || string(b[4:12]) == "ftypavis") {
		return "image/avif", 24 << 20
	}
	if in("zip docx pptx xlsx odt ods odp odg", ext) && bytes.HasPrefix(b, []byte("PK\x03\x04")) {
		return "application/zip", 12 << 20
	}
	if ext == "svg" {
		dec := xml.NewDecoder(bytes.NewReader(b))
		for {
			tok, err := dec.Token()
			if err != nil {
				break
			}
			switch v := tok.(type) {
			case xml.Directive:
				return "", 0
			case xml.StartElement:
				if v.Name.Local == "svg" && v.Name.Space == "http://www.w3.org/2000/svg" {
					return "application/octet-stream", 2 << 20
				}
				return "", 0
			}
		}
	}
	if in("txt log md markdown html htm xml css scss json yaml yml csv tsv js jsx ts tsx mjs cjs go py rs c cpp h hpp cs java php rb sh bash sql toml ini env conf lua swift kt vue svelte graphql diff r tex", ext) && !bytes.Contains(b, []byte{0}) {
		// A final rune may span the 512-byte sniff boundary.
		for len(b) > 0 && utf8.FullRune(b) {
			r, n := utf8.DecodeRune(b)
			if r == utf8.RuneError && n == 1 {
				return "", 0
			}
			b = b[n:]
		}
		return "text/plain", 2 << 20
	}
	return "", 0
}

func sendPreview(c fiber.Ctx, stream *driveStream, obj connectors.Object, thumb bool) error {
	reject := func(status int, message string) error {
		stream.Close()
		c.Response().Header.Del("Content-Disposition")
		return c.Status(status).JSON(fiber.Map{"message": message})
	}
	reader := bufio.NewReader(stream.Reader)
	sniff := 512
	if extension(obj.Key) == "svg" {
		sniff = 4096
	}
	header, err := reader.Peek(sniff)
	if err != nil && err != io.EOF {
		return reject(502, "Could not read file")
	}
	expected, limit := previewType(extension(obj.Key), header, thumb)
	if expected == "" {
		return reject(415, "Unsupported preview format")
	}
	if obj.Size > limit {
		return reject(413, fmt.Sprintf("Preview limit is %d MiB. Download the file instead.", limit>>20))
	}
	c.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	c.Set("Content-Type", expected)
	stream.Reader = io.LimitReader(reader, limit+1)
	return c.SendStream(stream, -1)
}
