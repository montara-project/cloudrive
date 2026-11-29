package main

import (
	"cloudrive/server/internal/app"
	"cloudrive/server/internal/config"
	"cloudrive/server/internal/handlers"
	"cloudrive/server/internal/handlers/s3gateway"
	"cloudrive/server/internal/middlewares"
	"context"
	"fmt"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/gofiber/fiber/v3/middleware/compress"
	"github.com/gofiber/fiber/v3/middleware/cors"
	"github.com/gofiber/fiber/v3/middleware/helmet"
	"github.com/gofiber/fiber/v3/middleware/limiter"
	"github.com/gofiber/fiber/v3/middleware/logger"
	"github.com/gofiber/fiber/v3/middleware/recover"
	"github.com/gofiber/fiber/v3/middleware/requestid"
	"github.com/gofiber/fiber/v3/middleware/static"
)

func serve(app *app.Application) error {
	trustedProxies := app.Config.App.TrustedProxies

	// Fiber Configuration
	server := fiber.New(fiber.Config{
		BodyLimit:    2 * 1024 * 1024, // 2MB
		IdleTimeout:  time.Minute,
		ReadTimeout:  20 * time.Second,
		WriteTimeout: 3 * time.Minute,
		// TrustProxy requires an explicit proxy allow-list to be meaningful;
		// without one it treats every connection as a direct client, so the
		// real remote IP is used. Configure proxy addresses via TRUSTED_PROXIES.
		//
		// EnableIPValidation makes c.IP() walk X-Forwarded-For from the right
		// and return the first hop that is not a trusted proxy, instead of the
		// raw "client, proxy" header. That single IP is what the logger and
		// the rate limiter see, and a client-forged leftmost entry is ignored.
		// Behind Cloudflare, its ranges must be in TRUSTED_PROXIES too.
		ProxyHeader:        "X-Forwarded-For",
		EnableIPValidation: true,
		TrustProxy:         len(trustedProxies) > 0,
		TrustProxyConfig: fiber.TrustProxyConfig{
			Proxies: trustedProxies,
		},
		// Validation → 422 {message, errors[]}, apperr kinds → their status,
		// anything else → a logged, generic 500.
		ErrorHandler: middlewares.ErrorHandler(app.Logger),
	})

	// IP blocking sits before the logger so it reads the final status (see
	// middlewares.IPBlock). Only password sign-in counts on the API: magic
	// link and bearer tokens are long random values nobody guesses.
	ipBlockConfig := middlewares.IPBlockConfig{
		Blocked:     app.Config.App.BlockedIPs,
		Exempt:      trustedProxies,
		MaxFailures: app.Config.App.IPBlockMaxFailures,
		Duration:    app.Config.App.IPBlockDuration,
		Logger:      app.Logger,
	}
	apiIPBlockConfig := ipBlockConfig
	apiIPBlockConfig.IsFailure = func(c fiber.Ctx) bool {
		return c.Method() == fiber.MethodPost &&
			c.Path() == authBasePath+"/email-password/sign-in" &&
			c.Response().StatusCode() == fiber.StatusUnauthorized
	}
	apiIPBlockConfig.Denied = func(c fiber.Ctx) error {
		return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"message": "Forbidden"})
	}
	apiIPBlock, err := middlewares.IPBlock(apiIPBlockConfig)
	if err != nil {
		return err
	}

	// Middleware
	server.Use(recover.New())
	server.Use(apiIPBlock)
	server.Use(logger.New())
	server.Use(helmet.New(helmet.Config{
		// The default require-corp blocks the cross-origin fonts and scripts
		// the SPA loads from CDNs; the API's JSON is unaffected.
		CrossOriginEmbedderPolicy: "unsafe-none",
		// CSP for the SPA this server ships (dev uses the Vite server, which
		// is unaffected). Allows the two third-party origins index.html loads
		// (analytics script + Google Fonts); `unsafe-inline` styles are the
		// React style-attribute baseline. Verify the analytics endpoints in
		// production if the script ever calls home to another host.
		ContentSecurityPolicy: "default-src 'self'; " +
			"script-src 'self' https://analytics.masb0ymas.com; " +
			"style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
			"font-src 'self' https://fonts.gstatic.com data:; " +
			"img-src 'self' data: https:; " +
			"connect-src 'self' https://analytics.masb0ymas.com; " +
			"object-src 'none'; base-uri 'self'; frame-ancestors 'self'",
		// No-op over plain http; enforced by browsers once TLS terminates.
		HSTSMaxAge: 31536000,
	}))
	server.Use(requestid.New())
	server.Use(compress.New())

	// CORS — CORS_ALLOWED_ORIGINS is a comma-separated list; Fiber rejects the
	// whole value as one malformed origin unless it is split first.
	allowOrigins := strings.Split(app.Config.App.CORSAllowedOrigins, ",")
	for i, origin := range allowOrigins {
		allowOrigins[i] = strings.TrimSpace(origin)
	}

	server.Use(cors.New(cors.Config{
		AllowOrigins:     allowOrigins,
		AllowMethods:     []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowHeaders:     []string{"Origin", "Content-Type", "Accept", "Authorization"},
		AllowCredentials: true,
		MaxAge:           3600,
	}))

	// Rate Limit. The limit is keyed on the client IP; loopback is exempted
	// only in development so local tooling is not throttled. In production the
	// exemption would let any request forwarded from a reverse proxy bypass the
	// limiter entirely, so it is disabled there.
	//
	// The SPA's hashed bundles are exempt: one page load fetches dozens of
	// them, which would eat the API's budget, and they are immutable files
	// browsers cache for a year.
	server.Use(limiter.New(limiter.Config{
		Max:        100,
		Expiration: 1 * time.Minute,
		Next:       skipRateLimit(app.Config.App.Env == config.EnvDevelopment),
		LimitReached: func(c fiber.Ctx) error {
			return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{
				"error": "Too many requests",
			})
		},
	}))

	// Auth endpoints get their own, tighter budget: sign-in, magic-link and
	// password-reset are the credential-guessing surface, and Authula has no
	// built-in lockout. Still generous enough for /me probes and normal
	// sign-in retries.
	server.Use("/api/v1/auth", limiter.New(limiter.Config{
		Max:        60,
		Expiration: 1 * time.Minute,
		LimitReached: func(c fiber.Ctx) error {
			return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{
				"error": "Too many requests",
			})
		},
	}))

	server.Use(static.New("./public"))

	// Initial Routes
	routes(server, app)

	// The SPA answers whatever the API routes did not: its built files, then
	// index.html for client-side routes. /v1 and /health stay API-only.
	if dir := app.Config.App.SPADir; dir != "" {
		spa, err := middlewares.SPA(middlewares.SPAConfig{
			FS:      os.DirFS(dir),
			Exclude: []string{"/api"},
		})
		if err != nil {
			return err
		}
		server.Use(spa)
	}

	// The signal context closes both listeners on SIGINT/SIGTERM and lets
	// in-flight requests drain before the shutdown completes.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	// S3-compatible gateway: a separate Fiber app with its own listener —
	// different dialect (XML, path-style, SigV4) from the JSON REST API, so
	// middlewares like CORS/limiter/compress must not apply. Disabled when
	// S3_API_PORT is 0.
	var gateway *fiber.App
	if app.Config.S3.APIPort != 0 {
		gateway = fiber.New(fiber.Config{
			BodyLimit: 5 * 1024 * 1024 * 1024, // 5GB: object PUT streams through
			// Body must be a stream, not a buffered copy: object PUTs are
			// proxied to the backing store as they arrive.
			StreamRequestBody: true,
			// Large uploads legitimately take a long time; only idle
			// connections are bounded.
			ReadTimeout:  10 * time.Minute,
			WriteTimeout: 10 * time.Minute,
			IdleTimeout:  time.Minute,
			// Same proxy trust as the API, so the limiter and IP blocking key
			// on the client rather than the proxy in front of the gateway.
			ProxyHeader:        "X-Forwarded-For",
			EnableIPValidation: true,
			TrustProxy:         len(trustedProxies) > 0,
			TrustProxyConfig: fiber.TrustProxyConfig{
				Proxies: trustedProxies,
			},
			ErrorHandler: func(c fiber.Ctx, err error) error {
				return c.Status(fiber.StatusInternalServerError).SendString("InternalError")
			},
		})

		// The gateway answers every auth failure (unknown access key, bad
		// signature, foreign bucket) with 403.
		gatewayIPBlockConfig := ipBlockConfig
		gatewayIPBlockConfig.IsFailure = func(c fiber.Ctx) bool {
			return c.Response().StatusCode() == fiber.StatusForbidden
		}
		gatewayIPBlockConfig.Denied = func(c fiber.Ctx) error {
			return c.Status(fiber.StatusForbidden).SendString("AccessDenied")
		}
		gatewayIPBlock, err := middlewares.IPBlock(gatewayIPBlockConfig)
		if err != nil {
			return err
		}

		gateway.Use(recover.New())
		gateway.Use(gatewayIPBlock)
		gateway.Use(logger.New())
		// The gateway is internet-facing and SigV4 verification is cheap to
		// spam; bound it independently of the JSON API's limiter.
		gateway.Use(limiter.New(limiter.Config{
			Max:        600,
			Expiration: 1 * time.Minute,
			LimitReached: func(c fiber.Ctx) error {
				return c.Status(fiber.StatusTooManyRequests).SendString("SlowDown")
			},
		}))

		s3gateway.Register(gateway, &s3gateway.Service{
			Repos: s3gateway.RepoAdapter{
				S3Credentials:  &app.Repositories.S3Credential,
				S3Buckets:      &app.Repositories.S3Bucket,
				StorageAccount: &app.Repositories.StorageAccount,
			},
			Registry: handlers.ConnectorRegistry(app),
		})

		go func() {
			app.Logger.Info("s3 gateway started", "addr", app.Config.S3.APIPort)
			if err := gateway.Listen(fmt.Sprintf(":%d", app.Config.S3.APIPort), fiber.ListenConfig{GracefulContext: ctx}); err != nil {
				app.Logger.Error("failed to start s3 gateway", "error", err)
			}
		}()
	}

	// The API listens in the foreground: GracefulContext closes the
	// listeners on the signal and drains in-flight requests before Listen
	// returns.
	app.Logger.Info("server started on port", "port", app.Config.App.Port)
	err = server.Listen(fmt.Sprintf(":%d", app.Config.App.Port), fiber.ListenConfig{GracefulContext: ctx})

	// The gateway shares the graceful context, so its listener is already
	// closed when we get here; Shutdown only waits out its in-flight
	// requests.
	if gateway != nil {
		if err := gateway.Shutdown(); err != nil {
			app.Logger.Error("failed to stop s3 gateway", "error", err)
		}
	}

	return err
}

// skipRateLimit reports which requests bypass the global limiter: the SPA's
// hashed bundles always, and loopback only in development.
func skipRateLimit(isDev bool) func(fiber.Ctx) bool {
	return func(c fiber.Ctx) bool {
		if strings.HasPrefix(c.Path(), middlewares.SPAAssetsPrefix) {
			return true
		}
		return isDev && (c.IP() == "127.0.0.1" || c.IP() == "::1")
	}
}
