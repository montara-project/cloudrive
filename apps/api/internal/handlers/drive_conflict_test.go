package handlers

import (
	"context"
	"io"
	"log/slog"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/middlewares"
	"github.com/gofiber/fiber/v3"
)

type conflictEditor string

func (mode conflictEditor) Drive(_ context.Context, op connectors.DriveOperation) (io.ReadCloser, connectors.Object, error) {
	if op.ID != "selected" {
		return nil, connectors.Object{}, connectors.ErrMissing
	}
	obj := connectors.Object{Key: op.Key, ID: op.ID, Size: 12, ETag: "v1"}
	data := "fLaC12345678"
	if mode == "ambiguous" {
		return nil, obj, connectors.ErrAmbiguousPath
	}
	if op.Range == "bytes=5-" {
		data = data[5:]
		switch mode {
		case "size":
			obj.Size++
		case "id":
			obj.ID = "other"
		case "etag":
			obj.ETag = "v2"
		case "modified":
			obj.LastModified = time.Unix(1, 0)
		case "provider":
			return nil, obj, connectors.ErrCollision
		case "revoked":
			return nil, obj, connectors.ErrDenied
		}
	}
	return io.NopCloser(strings.NewReader(data)), obj, nil
}

func TestDownloadConflict(t *testing.T) {
	for mode, want := range map[conflictEditor]int{"ambiguous": 409, "size": 409, "id": 409, "etag": 409, "modified": 409, "provider": 409, "revoked": 403, "same": 206} {
		t.Run(string(mode), func(t *testing.T) {
			api := fiber.New(fiber.Config{ErrorHandler: middlewares.ErrorHandler(slog.Default())})
			api.Get("/", func(c fiber.Ctx) error { return executeDrive(c, mode, "download") })
			req := httptest.NewRequest("GET", "/?key=private.flac&id=selected&preview=true", nil)
			if mode != "ambiguous" {
				req.Header.Set("Range", "bytes=5-")
			}
			res, err := api.Test(req)
			if err != nil {
				t.Fatal(err)
			}
			defer res.Body.Close()
			b, err := io.ReadAll(res.Body)
			if err != nil || res.StatusCode != want || want == 409 && (!strings.Contains(string(b), "Refresh the folder") || strings.Contains(string(b), "private.flac")) || want == 206 && string(b) != "2345678" {
				t.Fatal(err, res.StatusCode, string(b))
			}
		})
	}
}
