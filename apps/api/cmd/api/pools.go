package main

import (
	"cloudrive/api/internal/app"
	"cloudrive/api/internal/handlers"
	"cloudrive/api/internal/middlewares"
	"github.com/gofiber/fiber/v3"
)

func registerPools(v1 fiber.Router, app *app.Application) {
	h, m := handlers.New(app).Pool, middlewares.New(app)
	const path = "/workspaces/:wsId/pools"
	v1.Get(path, m.Authorization, h.List)
	v1.Post(path, m.Authorization, h.Create)
	v1.Get(path+"/folders", m.Authorization, h.Folders)
	v1.Get(path+"/discover", m.Authorization, h.Discover)
	v1.Get(path+"/suggestions", m.Authorization, h.Suggestions)
	v1.Get(path+"/history", m.Authorization, h.History)
	v1.Get(path+"/locations", m.Authorization, h.Locations)
	v1.Get(path+"/:poolId", m.Authorization, h.Get)
	v1.Patch(path+"/:poolId", m.Authorization, h.Update)
	v1.Delete(path+"/:poolId", m.Authorization, h.Delete)
	v1.Post(path+"/:poolId/refresh", m.Authorization, h.Refresh)
	v1.Post(path+"/:poolId/members/share", m.Authorization, h.ShareMember)
	v1.Get(path+"/:poolId/files", m.Authorization, h.Files)
}
