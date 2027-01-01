package main

import (
	"cloudrive/api/internal/app"
	"cloudrive/api/internal/config"
	"cloudrive/api/internal/handlers"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/middlewares"
	"github.com/gofiber/fiber/v3"
	"github.com/gofiber/fiber/v3/middleware/limiter"
	"strings"
	"time"
)

func poolLimitReached(c fiber.Ctx) error {
	handlers.PoolUploadRateLimited()
	return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{"code": "rate_limited", "message": "Too many requests"})
}

// poolSessionLimit gives each user in each workspace a budget as large as the
// one for chunks. It must run after authorization.
func poolSessionLimit(skip func(fiber.Ctx) bool) fiber.Handler {
	return limiter.New(limiter.Config{
		Max:          1200,
		Expiration:   time.Minute,
		Next:         skip,
		LimitReached: poolLimitReached,
		KeyGenerator: func(c fiber.Ctx) string {
			uid, _ := lib.ContextGetUID(c)
			return uid.String() + "/" + strings.ToLower(c.Params("wsId"))
		},
	})
}

func registerPoolUploads(v1 fiber.Router, app *app.Application) {
	h, m := handlers.NewPoolUploads(app), middlewares.New(app)
	const path = "/workspaces/:wsId/pools/:poolId/uploads"
	limit := poolSessionLimit(skipRateLimit(app.Config.App.Env == config.EnvDevelopment, app.Config.App.RateLimitExemptIPs))
	v1.Post(path, m.Authorization, limit, h.Create)
	v1.Get(path+"/:uploadId", m.Authorization, limit, h.Get)
	v1.Put(path+"/:uploadId/chunk", m.Authorization, h.Chunk)
	v1.Post(path+"/:uploadId/cancel", m.Authorization, limit, h.Cancel)
}
