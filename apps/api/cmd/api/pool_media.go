package main

import (
	"cloudrive/api/internal/app"
	"cloudrive/api/internal/handlers"
	"cloudrive/api/internal/middlewares"
	"github.com/gofiber/fiber/v3"
)

func registerPoolFiles(v1 fiber.Router, app *app.Application) {
	h, m := handlers.NewPoolMedia(app), middlewares.New(app)
	const path = "/workspaces/:wsId/pools/:poolId"
	v1.Get(path+"/files/:fileId/download", m.Authorization, h.Download)
	v1.Get(path+"/files/:fileId/preview", m.Authorization, h.Preview)
	v1.Get(path+"/files/:fileId/media-url", m.Authorization, h.MediaURL)
	v1.Get(path+"/files/:fileId/media", handlers.MediaAuthorization(app.Config.App.Secret), h.Preview)
	v1.Post(path+"/folders", m.Authorization, h.CreateFolder)
	v1.Patch(path+"/files/:fileId", m.Authorization, h.Update)
	v1.Post(path+"/files/:fileId/trash", m.Authorization, h.Trash)
}
