package main

import (
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v3"
)

func TestPoolChunkBudget(t *testing.T) {
	server := fiber.New()
	server.Use(apiLimit(false, nil))
	server.Use(func(c fiber.Ctx) error { return c.SendStatus(204) })
	check := func(method, path string, want int) {
		t.Helper()
		res, err := server.Test(httptest.NewRequest(method, path, nil))
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != want {
			t.Fatalf("%s %s got %d want %d", method, path, res.StatusCode, want)
		}
	}
	const uploads = "/v1/workspaces/w/pools/p/uploads"
	for range 1200 {
		check("PUT", uploads+"/a/chunk?offset=0", 204)
	}
	check("PUT", uploads+"/b/chunk", 429)
	check("GET", uploads+"/a", 204)
	for range 99 {
		check("POST", uploads, 204)
	}
	check("POST", uploads+"/a/chunk", 429)
	check("PUT", "/other/chunk", 429)
}
