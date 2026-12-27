package handlers

import (
	"bufio"
	"io"
	"net/http"
	"path"
	"strings"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
)

const maxDrivePreview = 16 << 20

// Keep attachment disposition for direct navigation. Only the authenticated
// viewer creates an inline Blob, after checking the type and actual length.
func sendPreview(c fiber.Ctx, stream *driveStream, obj connectors.Object) error {
	reject := func(status int, message string) error {
		stream.Close()
		c.Response().Header.Del("Content-Disposition")
		return c.Status(status).JSON(fiber.Map{"message": message})
	}
	if obj.Size > maxDrivePreview {
		return reject(413, "Preview limit is 16 MiB. Download the file instead.")
	}
	expected := map[string]string{
		".pdf": "application/pdf", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
		".png": "image/png", ".webp": "image/webp", ".gif": "image/gif",
	}[strings.ToLower(path.Ext(obj.Key))]
	reader := bufio.NewReader(stream.Reader)
	header, err := reader.Peek(512)
	if err != nil && err != io.EOF {
		return reject(502, "Could not read file")
	}
	if expected == "" || http.DetectContentType(header) != expected {
		return reject(415, "Unsupported preview format")
	}
	c.Set("X-Content-Type-Options", "nosniff")
	c.Set("Content-Type", expected)
	// Exports may have no size. One extra byte signals overflow to the
	// viewer, avoiding a truncated but apparently successful preview.
	stream.Reader = io.LimitReader(reader, maxDrivePreview+1)
	return c.SendStream(stream, -1)
}
