package main

import (
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/gofiber/fiber/v3/middleware/limiter"
)

func TestSkipRateLimitInProduction(t *testing.T) {
	server := fiber.New()
	server.Use(limiter.New(limiter.Config{
		Max:        1,
		Expiration: time.Minute,
		Next:       skipRateLimit(false, nil),
	}))
	server.Get("/*", func(c fiber.Ctx) error { return c.SendStatus(fiber.StatusOK) })

	get := func(path string) int {
		t.Helper()
		resp, err := server.Test(httptest.NewRequest(fiber.MethodGet, path, nil))
		if err != nil {
			t.Fatal(err)
		}
		return resp.StatusCode
	}

	if code := get("/health"); code != fiber.StatusOK {
		t.Fatalf("first api call: got %d, want 200", code)
	}
	if code := get("/health"); code != fiber.StatusTooManyRequests {
		t.Fatalf("second api call: got %d, want 429", code)
	}
}

func TestSkipRateLimitExemptIP(t *testing.T) {
	server := fiber.New()
	server.Use(limiter.New(limiter.Config{
		Max:        1,
		Expiration: time.Minute,
		Next:       skipRateLimit(false, []string{"0.0.0.0"}),
	}))
	server.Get("/*", func(c fiber.Ctx) error { return c.SendStatus(fiber.StatusOK) })

	for i := range 3 {
		resp, err := server.Test(httptest.NewRequest(fiber.MethodGet, "/health", nil))
		if err != nil {
			t.Fatal(err)
		}
		if resp.StatusCode != fiber.StatusOK {
			t.Fatalf("call %d from exempt IP: got %d, want 200", i+1, resp.StatusCode)
		}
	}
}
