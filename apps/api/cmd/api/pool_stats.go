package main

import (
	"cloudrive/api/internal/app"
	"cloudrive/api/internal/handlers"
	"cloudrive/api/internal/middlewares"
	"github.com/gofiber/fiber/v3"
)

func registerPoolStats(v1 fiber.Router, app *app.Application) {
	h, m := handlers.NewPoolStats(app), middlewares.New(app)
	v1.Get("/workspaces/:wsId/pools/:poolId/distribution", m.Authorization, h.Distribution)
}
