package middlewares

import (
	"slices"

	"github.com/gofiber/fiber/v3"
)

// CORSOnReject adds the CORS headers to a rejection under Authula's path.
// Authula answers CORS for its own routes, and the app's CORS middleware skips
// them, so a refusal from a middleware that runs before Authula (rate limit,
// Turnstile) would go out without Access-Control-Allow-Origin and surface in
// the browser as a generic "Network Error". Mount it before those middlewares;
// a response that already carries CORS headers is left untouched.
func CORSOnReject(origins []string) fiber.Handler {
	return func(c fiber.Ctx) error {
		err := c.Next()
		origin := c.Get(fiber.HeaderOrigin)
		if err == nil || origin == "" || !slices.Contains(origins, origin) ||
			len(c.Response().Header.Peek(fiber.HeaderAccessControlAllowOrigin)) > 0 {
			return err
		}
		c.Set(fiber.HeaderAccessControlAllowOrigin, origin)
		c.Set(fiber.HeaderAccessControlAllowCredentials, "true")
		c.Vary(fiber.HeaderOrigin)
		return err
	}
}
