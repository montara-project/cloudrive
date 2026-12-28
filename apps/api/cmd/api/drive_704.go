package main

import (
	"cloudrive/api/internal/app"
	"cloudrive/api/internal/handlers"
	"cloudrive/api/internal/middlewares"
	"github.com/gofiber/fiber/v3"
)

func registerDrive704(v1 fiber.Router, app *app.Application) {
	h, m := handlers.New(app), middlewares.New(app)
	const path = "/workspaces/:wsId/drive/:accountId/tools/"
	for _, op := range []string{"item", "search", "activity", "revisions", "export", "changes"} {
		v1.Get(path+op, m.Authorization, h.S3Gateway.Tools704(op))
	}
	v1.Get(path+"status", m.Authorization, h.S3Gateway.Tools704("status"))
	v1.Post(path+"cancel", m.Authorization, h.S3Gateway.Tools704("cancel"))
	v1.Post(path+"restore", m.Authorization, h.S3Gateway.Tools704("restore"))
}
