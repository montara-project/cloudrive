package main

import (
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v3"
)

func TestDriveUploadChunkBudget(t *testing.T) {
	server := fiber.New()
	server.Use(apiLimit(false, nil))
	server.Use(func(c fiber.Ctx) error { return c.SendStatus(204) })
	for i := range 101 {
		resp, err := server.Test(httptest.NewRequest("PUT", "/v1/workspaces/ws/drive/account/uploads/session/chunk", nil))
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != 204 {
			t.Fatalf("chunk %d got %d", i, resp.StatusCode)
		}
	}
}
