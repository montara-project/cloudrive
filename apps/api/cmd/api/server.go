package main

import (
	"cloudrive/api/internal/app"
	"cloudrive/api/internal/config"
	"cloudrive/api/internal/handlers"
	"cloudrive/api/internal/handlers/s3gateway"
	"cloudrive/api/internal/middlewares"
	"context"
	"fmt"
	"github.com/valyala/fasthttp"
	"os"
	"os/signal"
	"regexp"
	"slices"
	"strings"
	"syscall"
	"time"

	"github.com/getsentry/sentry-go"
	sentryfiber "github.com/gofiber/contrib/v3/sentry"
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

// Only enable on an origin reachable exclusively through the Cloudflare
// tunnel and trusted local reverse proxy. Traefik can replace XFF.
func clientIPHeader() string {
	if os.Getenv("CLOUDRIVE_CLOUDFLARE_PROXY") == "true" {
		return "CF-Connecting-IP"
	}
	return "X-Forwarded-For"
}

var poolChunkPath = regexp.MustCompile(`(?i)^/v1/(workspaces/[^/]+/(pools|virtual-pools|drive)/[^/]+|public-links/drop)/uploads/[^/]+/chunk/?$`)

// Create, status and cancel. A batch needs at least one of them per file.
var poolSessionPath = regexp.MustCompile(`(?i)^/v1/workspaces/[^/]+/pools/[^/]+/uploads(/[^/]+(/cancel)?)?/?$`)

func serve(app *app.Application) error {
	trustedProxies := app.Config.App.TrustedProxies

	// Fiber Configuration
	server := fiber.New(fiber.Config{
		BodyLimit:         2 * 1024 * 1024, // buffered requests
		StreamRequestBody: true,            // Drive uploads enforce a separate limit while streaming
		IdleTimeout:       time.Minute,
		ReadTimeout:       20 * time.Second,
		WriteTimeout:      3 * time.Minute,
		// TrustProxy requires an explicit proxy allow-list to be meaningful;
		// without one it treats every connection as a direct client, so the
		// real remote IP is used. Configure proxy addresses via TRUSTED_PROXIES.
		//
		// Resolve the configured header only for trusted proxy peers.
		ProxyHeader:        clientIPHeader(),
		EnableIPValidation: true,
		TrustProxy:         len(trustedProxies) > 0,
		TrustProxyConfig: fiber.TrustProxyConfig{
			Proxies: trustedProxies,
		},
		// Validation → 422 {message, errors[]}, apperr kinds → their status,
		// anything else → a logged, generic 500.
		ErrorHandler: middlewares.ErrorHandler(app.Logger),
	})

	// Avoid waiting for fasthttp's 8 KiB pre-read under the header deadline
	// on slow uploads. The handler enforces the full size and idle limits.
	uploadPath := regexp.MustCompile(`(?i)^/v1/workspaces/[^/]+/drive/[^/]+/upload/?$`)
	server.Server().HeaderReceived = func(h *fasthttp.RequestHeader) fasthttp.RequestConfig {
		path, _, _ := strings.Cut(string(h.RequestURI()), "?")
		if h.IsPut() && (uploadPath.MatchString(path) || poolChunkPath.MatchString(path)) {
			return fasthttp.RequestConfig{MaxRequestBodySize: 1}
		}
		return fasthttp.RequestConfig{}
	}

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
	server.Use("/v1/public-links", handlers.MaskPublicLink)
	server.Use(handlers.MaskMediaToken)
	// Sentry reports panics, and only when a DSN is configured.
	if dsn := app.Config.Sentry.DSN; dsn != "" {
		if err := sentry.Init(sentry.ClientOptions{
			Dsn:         dsn,
			Environment: app.Config.App.Env,
		}); err != nil {
			return fmt.Errorf("init sentry: %w", err)
		}
		defer sentry.Flush(5 * time.Second)

		server.Use(sentryfiber.New(sentryfiber.Config{
			Repanic:         true,
			WaitForDelivery: true,
			Timeout:         5 * time.Second,
		}))
	}
	server.Use(apiIPBlock)
	server.Use(logger.New())
	server.Use(helmet.New(helmet.Config{
		// No-op over plain http; enforced by browsers once TLS terminates.
		HSTSMaxAge: 31536000,
	}))
	server.Use(requestid.New())
	server.Use(compress.New(compress.Config{Next: skipCompression}))

	// CORS — CORS_ALLOWED_ORIGINS is a comma-separated list; Fiber rejects the
	// whole value as one malformed origin unless it is split first. Authula
	// answers CORS for its own routes, so Fiber skips them (except app-owned
	// routes under authBasePath such as /v1/auth/providers).
	allowOrigins := splitOrigins(app.Config.App.CORSAllowedOrigins)

	server.Use(apiCORS(allowOrigins))

	// Rate Limit. The limit is keyed on the client IP; loopback is exempted
	// only in development so local tooling is not throttled. In production the
	// exemption would let any request forwarded from a reverse proxy bypass the
	// limiter entirely, so it is disabled there.
	isDev := app.Config.App.Env == config.EnvDevelopment
	exemptIPs := app.Config.App.RateLimitExemptIPs

	server.Use(apiLimit(isDev, exemptIPs))

	server.Use(static.New("./public"))

	// Initial Routes (auth rate limit, Turnstile, and CORS-on-reject are
	// mounted on authBasePath inside routes).
	routes(server, app, allowOrigins)

	// The signal context closes both listeners on SIGINT/SIGTERM and lets
	// in-flight requests drain before the shutdown completes.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	stopCategories := handlers.StartCategoryWorker(ctx, app)
	defer stopCategories()
	stopWatches := handlers.StartGoogleWatches(ctx, app)
	defer stopWatches()
	stopTransfers := handlers.StartTransferWorker(ctx, app)
	defer stopTransfers()

	// S3-compatible gateway: a separate Fiber app with its own listener —
	// different dialect (XML, path-style, SigV4) from the JSON REST API, so
	// middlewares like CORS/limiter/compress must not apply. Disabled when
	// S3_API_PORT is 0.
	var gateway *fiber.App
	if app.Config.S3.APIPort != 0 {
		gateway = fiber.New(fiber.Config{
			BodyLimit:      5 * 1024 * 1024 * 1024, // 5GB: object PUT streams through
			RequestMethods: s3gateway.Methods,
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
		// signature, foreign bucket) with 403, or with 401 on WebDAV.
		gatewayIPBlockConfig := ipBlockConfig
		// One connected app signs for all its users from one address, so a few
		// revoked keys must not block it. Sign-in keeps the strict rule.
		gatewayIPBlockConfig.Exempt = slices.Concat(trustedProxies, exemptIPs)
		gatewayIPBlockConfig.IsFailure = s3gateway.AuthFailed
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
			Next:       skipRateLimit(isDev, exemptIPs),
			// A sync of many small files needs more than this.
			SkipSuccessfulRequests: true,
			LimitReached:           s3gateway.SlowDown,
		}))

		s3gateway.Register(gateway, &s3gateway.Service{
			Repos: s3gateway.RepoAdapter{
				S3Credentials:  &app.Repositories.S3Credential,
				S3Buckets:      &app.Repositories.S3Bucket,
				StorageAccount: &app.Repositories.StorageAccount,
			},
			Registry: handlers.ConnectorRegistry(app),
			Pool:     handlers.GatewayPool(app),
			Logger:   app.Logger,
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

func apiCORS(allowOrigins []string) fiber.Handler {
	return cors.New(cors.Config{
		Next: func(c fiber.Ctx) bool {
			return strings.HasPrefix(c.Path(), authBasePath) && !isAppAuthRoute(c.Path())
		},
		AllowOrigins:     allowOrigins,
		AllowMethods:     []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		ExposeHeaders:    []string{"Accept-Ranges", "Content-Range", "Retry-After"},
		AllowHeaders:     []string{"Range", "Upload-Offset", "Origin", "Content-Type", "Accept", "Authorization", middlewares.HeaderTurnstileResponse},
		AllowCredentials: true,
		MaxAge:           86400,
	})
}

// Skip preflights, explicit exemptions and development loopback traffic.
func skipRateLimit(isDev bool, exemptIPs []string) func(fiber.Ctx) bool {
	return func(c fiber.Ctx) bool {
		if c.Method() == fiber.MethodOptions {
			return true
		}
		ip := c.IP()
		return slices.Contains(exemptIPs, ip) || (isDev && (ip == "127.0.0.1" || ip == "::1"))
	}
}

// Avoid buffering event streams in the response compressor.
func skipCompression(c fiber.Ctx) bool {
	path := strings.ToLower(strings.TrimRight(c.Path(), "/"))
	return strings.HasSuffix(path, "/download") || strings.HasSuffix(path, "/media") || strings.HasSuffix(path, "/drive/categories/status")
}

// Many watch channels can notify us through one Google IP. Keep this
// burst budget separate from interactive requests and still bound it by IP.
func apiLimit(isDev bool, exemptIPs []string) fiber.Handler {
	watch := limiter.New(limiter.Config{Max: 600, Expiration: time.Minute})
	// A single large file can consume the entire interactive budget.
	chunks := limiter.New(limiter.Config{Max: 1200, Expiration: time.Minute, LimitReached: poolLimitReached})
	// Users behind one address share this. poolSessionLimit then bounds each user.
	sessions := limiter.New(limiter.Config{Max: 2400, Expiration: time.Minute, Next: skipRateLimit(isDev, exemptIPs), LimitReached: poolLimitReached})
	// One screen of tiles would otherwise use up the interactive budget.
	thumbnails := limiter.New(limiter.Config{Max: 600, Expiration: time.Minute, Next: skipRateLimit(isDev, exemptIPs)})
	// Account polling and shell reads must not exhaust the browsing budget.
	polling := regexp.MustCompile(`^/v1/(workspaces/[^/]+/drive/[^/]+/tools/changes|storage/accounts/[^/]+/quota)$`)
	newLimit := func() fiber.Handler {
		return limiter.New(limiter.Config{
			Max:        100,
			Expiration: 1 * time.Minute,
			Next:       skipRateLimit(isDev, exemptIPs),
			LimitReached: func(c fiber.Ctx) error {
				return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{
					"error": "Too many requests",
				})
			},
		})
	}
	regular, shell, polls := newLimit(), newLimit(), newLimit()
	return func(c fiber.Ctx) error {
		if c.Method() == fiber.MethodGet {
			switch c.Path() {
			case "/v1/me", "/v1/organizations", "/v1/providers":
				return shell(c)
			}
			if polling.MatchString(c.Path()) {
				return polls(c)
			}
		}
		if c.Method() == fiber.MethodPost && c.Path() == handlers.GoogleWatchPath {
			return watch(c)
		}
		if c.Method() == fiber.MethodPut && poolChunkPath.MatchString(c.Path()) {
			return chunks(c)
		}
		if (c.Method() == fiber.MethodPost || c.Method() == fiber.MethodGet) && poolSessionPath.MatchString(c.Path()) {
			return sessions(c)
		}
		if c.Method() == fiber.MethodGet && strings.HasSuffix(c.Path(), "/media") && c.Query("thumbnail") == "true" {
			return thumbnails(c)
		}
		return regular(c)
	}
}
