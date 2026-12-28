package main

import (
	"cloudrive/api/internal/app"
	"cloudrive/api/internal/handlers"
	"cloudrive/api/internal/middlewares"
	"github.com/gofiber/fiber/v3"
)

func registerVirtualPools(v1 fiber.Router, app *app.Application) {
	h, m := handlers.New(app).Pool, middlewares.New(app)
	const path = "/workspaces/:wsId/pools"
	v1.Post(path+"/auto", m.Authorization, h.Auto)
	v1.Get(path+"/disabled", m.Authorization, h.Disabled)
}
