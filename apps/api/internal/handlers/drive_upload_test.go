package handlers

import (
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"context"
	"fmt"
	"github.com/gofiber/fiber/v3"
	"io"
	"net/http/httptest"
	"testing"
)

type zeros struct{}

func (zeros) Read(p []byte) (int, error) { clear(p); return len(p), nil }

func TestDriveUploadSizes(t *testing.T) {
	for _, size := range []int{0, maxDriveUpload, maxDriveUpload + 1} {
		t.Run(fmt.Sprint(size), func(t *testing.T) {
			api := fiber.New()
			api.Put("/", func(c fiber.Ctx) error {
				if size > 0 {
					c.Request().SetBodyStream(io.LimitReader(zeros{}, int64(size)), size)
				}
				return executeDrive(c, slowEditor{}, "upload")
			})
			resp, err := api.Test(httptest.NewRequest("PUT", "/?key=file", nil))
			if err != nil {
				t.Fatal(err)
			}
			defer resp.Body.Close()
			want := 204
			if size > maxDriveUpload {
				want = 413
			}
			if resp.StatusCode != want {
				t.Fatal(resp.StatusCode)
			}
		})
	}
}

type collisionEditor struct{}

func (collisionEditor) Drive(context.Context, connectors.DriveOperation) (io.ReadCloser, connectors.Object, error) {
	return nil, connectors.Object{}, connectors.ErrCollision
}

func TestDriveUploadConflict(t *testing.T) {
	api := fiber.New(fiber.Config{ErrorHandler: func(c fiber.Ctx, err error) error {
		status, _ := apperr.From(err)
		return c.SendStatus(status)
	}})
	const size = 3 << 20
	remaining := io.LimitReader(zeros{}, size)
	api.Put("/", func(c fiber.Ctx) error {
		c.Request().SetBodyStream(remaining, size)
		return executeDrive(c, collisionEditor{}, "upload")
	})
	res, err := api.Test(httptest.NewRequest("PUT", "/?key=file", nil))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if n, _ := io.Copy(io.Discard, remaining); n != 0 || res.StatusCode != 409 {
		t.Fatal("unread bytes", n, "status", res.StatusCode)
	}
}
