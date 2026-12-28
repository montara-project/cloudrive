package main

import (
	"cloudrive/api/internal/app"
	"cloudrive/api/internal/handlers"
	"cloudrive/api/internal/middlewares"
	"github.com/gofiber/fiber/v3"
)

func registerDrive703(v1 fiber.Router, app *app.Application) {
	h := handlers.New(app)
	m := middlewares.New(app)
	const root = "/workspaces/:wsId/drive/:accountId/access/"
	for _, op := range []string{"drives", "children", "item"} {
		v1.Get(root+op, m.Authorization, h.S3Gateway.Access703(op))
	}
	v1.Post(root+"change", m.Authorization, h.S3Gateway.Access703("change"))
}
