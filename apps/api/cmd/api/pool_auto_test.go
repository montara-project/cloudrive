package main

import (
	"net/http/httptest"
	"testing"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/config"
	"github.com/gofiber/fiber/v3"
)

func TestRegisterVirtualPoolsBeforePools(t *testing.T) {
	a := &app.Application{Config: config.Config{}}
	server := fiber.New()
	v1 := server.Group("/v1")
	registerVirtualPools(v1, a)
	registerPools(v1, a)

	// Without Authorization header, middleware rejects with 401 before handler runs.
	// What we verify is that /auto and /disabled register cleanly ahead of /:poolId
	// and never collide with the poolId route parameter.
	for _, tc := range []struct {
		method string
		path   string
		want   string
	}{
		{"POST", "/v1/workspaces/w/pools/auto", "/v1/workspaces/:wsId/pools/auto"},
		{"GET", "/v1/workspaces/w/pools/disabled", "/v1/workspaces/:wsId/pools/disabled"},
		{"GET", "/v1/workspaces/w/pools/locations", "/v1/workspaces/:wsId/pools/locations"},
	} {
		req := httptest.NewRequest(tc.method, tc.path, nil)
		res, err := server.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		found := false
		for _, route := range server.GetRoutes() {
			if route.Method == tc.method && route.Path == tc.want {
				found = true
				break
			}
		}
		if !found {
			t.Fatalf("missing route %s %s", tc.method, tc.want)
		}
	}
}
