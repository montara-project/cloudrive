package main

import (
	"cloudrive/api/internal/app"
	"cloudrive/api/internal/handlers"
	"cloudrive/api/internal/middlewares"
	"github.com/gofiber/fiber/v3"
)

func registerDrive702(v1 fiber.Router, app *app.Application) {
	h := handlers.New(app)
	m := middlewares.New(app)
	transfer := v1.Group("/workspaces/:wsId/drive/:accountId/transfer", m.Authorization)
	transfer.Post("/start", h.S3Gateway.Transfer702("start"))
	transfer.Get("/status", h.S3Gateway.Transfer702("status"))
	transfer.Post("/cancel", h.S3Gateway.Transfer702("cancel"))
}
