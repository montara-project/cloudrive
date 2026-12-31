package handlers

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"strings"

	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
)

// poolMediaObject is the identity the header cache compares. An unknown size is -1.
func poolMediaObject(dl connectors.PoolMediaDownload) connectors.Object {
	obj := connectors.Object{ID: dl.File.ID, ETag: dl.ETag, Size: -1, LastModified: dl.File.ModifiedAt}
	if dl.File.Size != nil {
		obj.Size = *dl.File.Size
	}
	return obj
}

func poolMediaConflict(cause string) error {
	slog.Warn("pool media range conflict", "cause", cause)
	return apperr.New(apperr.KindConflict, "Could not verify the selected file. Refresh the folder and select it again.")
}

// sendPoolMediaStream runs after the access checks of this request, so a cached
// header check never stands in for them.
func (h *poolMediaHandler) sendPoolMediaStream(c fiber.Ctx, ctx context.Context, s *driveStream, selected poolActingCandidate, key string) error {
	fail := func(status int) error { s.Close(); return c.SendStatus(status) }
	src, fileID, value := selected.source, selected.item.ID, c.Get("Range")
	// The key holds the name because the extension decides the media type.
	cacheKey := strings.Join([]string{"pool", selected.check.account.ID.String(), fileID, key}, "\x00")
	meta, warm := mediaHeaders.get(cacheKey)
	if warm {
		// A range the cached size cannot serve may be valid for a newer file.
		_, _, warm = connectors.MediaRange(value, meta.size)
	}
	if !warm {
		probe := ""
		if value != "" {
			probe = "bytes=0-511"
		}
		dl, err := src.PoolMediaDownload(ctx, fileID, probe)
		if err != nil {
			s.Close()
			return h.poolMediaErr(err)
		}
		s.body = dl.Body
		reader := bufio.NewReader(dl.Body)
		head, err := reader.Peek(512)
		if err != nil && err != io.EOF {
			return fail(fiber.StatusBadGateway)
		}
		kind := mediaType(extension(key), head)
		if kind == "" {
			return fail(fiber.StatusUnsupportedMediaType)
		}
		s.Reader = reader
		meta = mediaHeaders.put(cacheKey, kind, poolMediaObject(dl))
	}
	length := meta.size
	if meta.size > 0 {
		c.Set("Accept-Ranges", "bytes")
	}
	if value != "" {
		if meta.size <= 0 {
			return fail(fiber.StatusRequestedRangeNotSatisfiable)
		}
		start, end, ok := connectors.MediaRange(value, meta.size)
		if !ok {
			c.Set("Content-Range", fmt.Sprintf("bytes */%d", meta.size))
			return fail(fiber.StatusRequestedRangeNotSatisfiable)
		}
		length = end - start + 1
		if warm || start != 0 || end >= 512 {
			if s.body != nil {
				s.body.Close()
				s.body = nil
			}
			part, err := src.PoolMediaDownload(ctx, fileID, value)
			if err != nil {
				mediaHeaders.drop(cacheKey)
				s.Close()
				if errors.Is(err, connectors.ErrRangeNotSatisfiable) { // the file shrank
					return poolMediaConflict("range_size")
				}
				return h.poolMediaErr(err)
			}
			s.Reader, s.body = part.Body, part.Body
			if cause := meta.mismatch(poolMediaObject(part)); cause != "" {
				mediaHeaders.drop(cacheKey)
				s.Close()
				return poolMediaConflict(cause)
			}
		}
		c.Status(fiber.StatusPartialContent)
		c.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, meta.size))
	}
	if length >= 0 {
		s.Reader = io.LimitReader(s.Reader, length)
	}
	c.Set(fiber.HeaderContentType, meta.kind)
	return c.SendStream(s, int(length))
}
