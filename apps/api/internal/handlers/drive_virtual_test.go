package handlers

import (
	"net/http/httptest"
	"net/url"
	"testing"

	"cloudrive/api/internal/lib/apperr"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

// The nil editor panics when a request gets past the check.
func TestDriveRefusesVirtualBlobs(t *testing.T) {
	blob := "cloudrive-" + uuid.NewString()
	for _, action := range []string{"download", "upload", "folder", "rename", "move", "trash", "restore", "delete"} {
		app := fiber.New(fiber.Config{ErrorHandler: func(c fiber.Ctx, err error) error { status, _ := apperr.From(err); return c.SendStatus(status) }})
		app.Post("/", func(c fiber.Ctx) error { return executeDrive(c, nil, action) })
		queries := []url.Values{{"id": {"x"}, "key": {blob}, "destination": {"docs"}}}
		if action == "rename" || action == "move" {
			queries = append(queries, url.Values{"id": {"x"}, "key": {"a.txt"}, "destination": {blob}})
		}
		for _, q := range queries {
			res, err := app.Test(httptest.NewRequest("POST", "/?"+q.Encode(), nil))
			if err != nil {
				t.Fatal(err)
			}
			res.Body.Close()
			if res.StatusCode != 403 {
				t.Error(action, q, res.StatusCode)
			}
		}
	}
}
