package main

import (
	"cloudrive/api/internal/app"
	"cloudrive/api/internal/handlers"
	"cloudrive/api/internal/middlewares"
	"github.com/gofiber/fiber/v3"
)

func registerPoolUploads(v1 fiber.Router, app *app.Application) {
	h, m := handlers.NewPoolUploads(app), middlewares.New(app)
	const path = "/workspaces/:wsId/pools/:poolId/uploads"
	v1.Post(path, m.Authorization, h.Create)
	v1.Get(path+"/:uploadId", m.Authorization, h.Get)
	v1.Put(path+"/:uploadId/chunk", m.Authorization, h.Chunk)
	v1.Post(path+"/:uploadId/cancel", m.Authorization, h.Cancel)
}
