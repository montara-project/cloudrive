package middlewares

import (
	"cloudrive/server/internal/app"

	"github.com/gofiber/fiber/v3"
)

// Middlewares carries the middlewares' shared dependencies and the
// per-process guard instances built once in New.
type Middlewares struct {
	app *app.Application
	// idempotency is the scoped replay cache; the method value is mounted
	// per mutating route after Authorization.
	idempotency fiber.Handler
}

func New(app *app.Application) *Middlewares {
	return &Middlewares{
		app:         app,
		idempotency: newIdempotencyGuard(),
	}
}
