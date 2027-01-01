package main

import (
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v3"
)

func TestThumbnailsKeepInteractiveBudget(t *testing.T) {
	server := fiber.New()
	server.Use(apiLimit(false, nil))
	server.Use(func(c fiber.Ctx) error { return c.SendStatus(204) })
	get := func(path string) int {
		t.Helper()
		res, err := server.Test(httptest.NewRequest("GET", path, nil))
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res.StatusCode
	}
	const thumbnail = "/v1/workspaces/w/drive/a/media?thumbnail=true"
	for i := range 600 {
		if got := get(thumbnail); got != 204 {
			t.Fatal(i, got)
		}
	}
	if got := get(thumbnail); got != 429 {
		t.Fatal("thumbnails are not bounded", got)
	}
	if got := get("/v1/other"); got != 204 {
		t.Fatal("thumbnails used the interactive budget", got)
	}
}
