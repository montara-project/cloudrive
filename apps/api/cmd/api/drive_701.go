package main

import (
	"cloudrive/api/internal/app"
	"cloudrive/api/internal/handlers"
	"cloudrive/api/internal/middlewares"
	"github.com/gofiber/fiber/v3"
)

func registerDrive701(v1 fiber.Router, app *app.Application) {
	h := handlers.New(app)
	m := middlewares.New(app)
	const base = "/workspaces/:wsId/drive/:accountId/files/"
	v1.Get(base+"children", m.Authorization, h.S3Gateway.Files701)
	v1.Post(base+"change", m.Authorization, h.S3Gateway.Files701)
}
