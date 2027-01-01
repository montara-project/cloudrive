package main

import (
	"testing"

	"cloudrive/api/internal/app"
	"github.com/gofiber/fiber/v3"
)

func TestRegisterPoolFiles(t *testing.T) {
	r := fiber.New()
	v1 := r.Group("/v1")
	a := &app.Application{}
	registerPoolFiles(v1, a)
	registerPools(v1, a)
	want := map[string]bool{
		"GET /v1/workspaces/:wsId/pools/:poolId/files/:fileId/download":  false,
		"GET /v1/workspaces/:wsId/pools/:poolId/files/:fileId/preview":   false,
		"GET /v1/workspaces/:wsId/pools/:poolId/files/:fileId/media-url": false,
		"GET /v1/workspaces/:wsId/pools/:poolId/files/:fileId/media":     false,
		"POST /v1/workspaces/:wsId/pools/:poolId/folders":                false,
		"PATCH /v1/workspaces/:wsId/pools/:poolId/files/:fileId":         false,
		"POST /v1/workspaces/:wsId/pools/:poolId/files/:fileId/trash":    false,
	}
	for _, route := range r.GetRoutes() {
		key := route.Method + " " + route.Path
		if _, ok := want[key]; ok {
			want[key] = true
		}
	}
	for key, found := range want {
		if !found {
			t.Errorf("missing route %s", key)
		}
	}
}
