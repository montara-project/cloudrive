package main

import (
	"cloudrive/api/internal/handlers"
	"github.com/gofiber/fiber/v3"
	"net/http/httptest"
	"testing"
)

func TestWatchBurstIsSeparateAndBounded(t *testing.T) {
	server := fiber.New()
	server.Use(apiLimit(false, nil))
	server.Use(func(c fiber.Ctx) error { return c.SendStatus(204) })
	check := func(path string, n, limit int) {
		t.Helper()
		for i := 1; i <= n; i++ {
			res, err := server.Test(httptest.NewRequest("POST", path, nil))
			if err != nil {
				t.Fatal(err)
			}
			res.Body.Close()
			want := 204
			if i > limit {
				want = 429
			}
			if res.StatusCode != want {
				t.Fatalf("%s request %d got %d want %d", path, i, res.StatusCode, want)
			}
		}
	}
	check(handlers.GoogleWatchPath, 601, 600)
	check("/other", 101, 100)
}
