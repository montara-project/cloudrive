package main

import (
	"net/http/httptest"
	"testing"

	"cloudrive/api/internal/lib"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

func TestPoolSessionBudgetPerUserAndWorkspace(t *testing.T) {
	server := fiber.New()
	users := map[string]uuid.UUID{"a": uuid.New(), "b": uuid.New()}
	auth := func(c fiber.Ctx) error { lib.ContextSetUID(c, users[c.Get("X-User")]); return c.Next() }
	server.Post("/:wsId", auth, poolSessionLimit(nil), func(c fiber.Ctx) error { return c.SendStatus(204) })
	check := func(user, ws string, want int) {
		t.Helper()
		req := httptest.NewRequest("POST", "/"+ws, nil)
		req.Header.Set("X-User", user)
		res, err := server.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != want {
			t.Fatalf("%s in %s got %d want %d", user, ws, res.StatusCode, want)
		}
		if want == 429 && res.Header.Get("Retry-After") == "" {
			t.Fatal("429 without Retry-After")
		}
	}
	for range 1200 {
		check("a", "w1", 204)
	}
	check("a", "w1", 429)
	check("a", "W1", 429)
	check("a", "w2", 204)
	check("b", "w1", 204)
}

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
	// Visitors of an upload link share the chunk budget, not the one for navigation.
	const drop = "/v1/public-links/drop/uploads"
	for range 600 {
		check("PUT", uploads+"/a/chunk?offset=0", 204)
		check("PUT", drop+"/a/chunk?offset=0", 204)
	}
	check("PUT", uploads+"/b/chunk", 429)
	check("PUT", drop+"/b/chunk", 429)
	// Sessions have their own budget and leave the one for navigation alone.
	for range 800 {
		check("POST", uploads, 204)
		check("GET", uploads+"/a", 204)
		check("POST", uploads+"/a/cancel", 204)
	}
	check("POST", uploads, 429)
	check("GET", uploads+"/a", 429)
	for range 100 {
		check("GET", "/v1/workspaces/w/pools", 204)
	}
	check("GET", "/v1/workspaces/w/pools", 429)
	check("POST", uploads+"/a/chunk", 429)
	check("PUT", "/other/chunk", 429)
}

func TestVirtualChunkBudget(t *testing.T) {
	server := fiber.New()
	server.Use(apiLimit(false, nil))
	server.Use(func(c fiber.Ctx) error { return c.SendStatus(204) })
	const chunk = "/v1/workspaces/w/virtual-pools/p/uploads/id/chunk"
	for range 101 {
		res, err := server.Test(httptest.NewRequest("PUT", chunk, nil))
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != 204 {
			t.Fatalf("chunk used navigation budget: %d", res.StatusCode)
		}
	}
}
