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

func TestTunnelClientLimit(t *testing.T) {
	t.Setenv("CLOUDRIVE_CLOUDFLARE_PROXY", "true")
	server := fiber.New(fiber.Config{ProxyHeader: clientIPHeader(), TrustProxy: true, TrustProxyConfig: fiber.TrustProxyConfig{Proxies: []string{"0.0.0.0"}}, EnableIPValidation: true})
	server.Use(limiter.New(limiter.Config{Max: 1, Expiration: time.Minute}))
	server.Get("/", func(c fiber.Ctx) error { return c.SendStatus(200) })
	for i, ip := range []string{"203.0.113.1", "203.0.113.2", "203.0.113.1"} {
		req := httptest.NewRequest("GET", "/", nil)
		req.Header.Set("CF-Connecting-IP", ip)
		req.Header.Set("X-Forwarded-For", "172.21.0.1")
		res, err := server.Test(req)
		if err != nil || res.StatusCode != []int{200, 200, 429}[i] {
			t.Fatal(i, err, res)
		}
		res.Body.Close()
	}
}

func TestPreflightAndPollingBudgets(t *testing.T) {
	server := fiber.New()
	const origin = "https://ui.example.org"
	server.Use(apiCORS([]string{origin}))
	server.Use(apiLimit(false, nil))
	server.Use(func(c fiber.Ctx) error { return c.SendStatus(200) })
	check := func(method, path string, want int) {
		t.Helper()
		req := httptest.NewRequest(method, path, nil)
		req.Header.Set("Origin", origin)
		if method == "OPTIONS" {
			req.Header.Set("Access-Control-Request-Method", "GET")
		}
		res, err := server.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode != want || want == 204 && res.Header.Get("Access-Control-Max-Age") != "86400" || want == 429 && res.Header.Get("Retry-After") == "" {
			t.Fatal(path, res.StatusCode, res.Header)
		}
	}
	const drive = "/v1/workspaces/ws/drive"
	for range 100 {
		check("OPTIONS", drive, 204)
		check("OPTIONS", authBasePath+"/sign-in", 200)
		check("GET", drive+"/account/tools/changes", 200)
	}
	check("GET", "/v1/storage/accounts/a/quota", 429)
	for range 100 {
		check("GET", drive, 200)
	}
	check("GET", drive, 429)
	for _, path := range []string{"/v1/me", "/v1/organizations", "/v1/providers"} {
		check("GET", path, 200)
	}
}
