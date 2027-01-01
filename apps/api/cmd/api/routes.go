package main

import (
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/config"
	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/handlers"
	"cloudrive/api/internal/middlewares"

	fiberadapter "github.com/Authula/authula/adapters/fiber"
	"github.com/gofiber/fiber/v3"
	"github.com/gofiber/fiber/v3/middleware/limiter"
)

func routes(r *fiber.App, app *app.Application, allowOrigins []string) {
	h := handlers.New(app)
	m := middlewares.New(app)

	r.Get("/health", h.Health.Check)
	r.Post(handlers.GoogleWatchPath, handlers.GoogleWatchCallback(app))

	// Public auth capability discovery so the login page renders only the
	// sign-in methods enabled on this server (email/password, Google, GitHub,
	// Microsoft, OIDC, Turnstile). Registered before the Authula adapter which skips it.
	providers := oauthProviders(app.Config)
	enabled := func(name string) bool {
		p, ok := providers[name]
		return ok && p.IsEnabled()
	}
	r.Get(authBasePath+"/providers", func(c fiber.Ctx) error {
		return dtos.OK(c, fiber.Map{
			"email_password": app.Config.PasswordLogin(),
			"password_reset": app.Config.PasswordLogin() && app.Config.Resend.Enabled(),
			"magic_link":     app.Config.MagicLink(),
			"google":         enabled("google"),
			"github":         enabled("github"),
			"microsoft":      enabled("microsoft"),
			"oidc":           enabled(oidcProvider),
			"oidc_name":      app.Config.Auth.OIDC.ProviderName,
			"turnstile":      app.Config.Turnstile.Active(),
		})
	})

	// Email and password sign-in is enabled by default; it is blocked here
	// only when OIDC_DISABLE_PASSWORD_LOGIN is set while OIDC is configured,
	// making SSO the only way in. Blocked here rather than by disabling the
	// plugin, which the super-user seeder still needs.
	if !app.Config.PasswordLogin() {
		r.Use(authBasePath+"/email-password", func(fiber.Ctx) error { return fiber.ErrNotFound })
	}
	// Stops links mailed before the switch: Authula's hooks run even without the
	// plugin, and openEmailedLink would delete the user's accounts.
	if !app.Config.MagicLink() {
		r.Use(authBasePath+"/magic-link", func(fiber.Ctx) error { return fiber.ErrNotFound })
	}

	isDev := app.Config.App.Env == config.EnvDevelopment
	exemptIPs := app.Config.App.RateLimitExemptIPs

	// Authula serves every auth endpoint under /v1/auth with its own route
	// mappings. CORSOnReject sits before the auth limiter and Turnstile so
	// 403/429 refusals still carry Access-Control-Allow-Origin.
	r.Use(authBasePath,
		middlewares.CORSOnReject(allowOrigins),
		limiter.New(limiter.Config{
			Max:        60,
			Expiration: 1 * time.Minute,
			Next:       skipRateLimit(isDev, exemptIPs),
			LimitReached: func(c fiber.Ctx) error {
				return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{
					"error": "Too many requests",
				})
			},
		}),
		middlewares.Turnstile(app.Config.Turnstile.Active(), app.Config.Turnstile.Secret, app.Config.Turnstile.Hostnames),
		redirectFailedCallback(app.Config.App.WebURL),
		fiberadapter.New(fiberadapter.Config{
			Handler: app.Auth.Handler(),
			Next:    func(c fiber.Ctx) bool { return isAppAuthRoute(c.Path()) },
		}),
	)

	// Application routes that require a bearer token.
	v1 := r.Group("/v1")
	// Before the limiter on /public-links: one file needs many chunk requests.
	// The token stays in the Authorization header, see MaskPublicLink.
	drops := handlers.NewUploadLinks(app)
	v1.Get("/public-links/drop", drops.Open, drops.Info)
	v1.Post("/public-links/drop/uploads", drops.Open, drops.Start)
	v1.Get("/public-links/drop/uploads/:uploadId", drops.Open, drops.Status)
	v1.Put("/public-links/drop/uploads/:uploadId/chunk", drops.Open, drops.Chunk)
	v1.Post("/public-links/drop/uploads/:uploadId/cancel", drops.Open, drops.Cancel)
	v1.Post("/workspaces/:wsId/pools/:poolId/upload-links", m.Authorization, drops.Create)
	v1.Get("/workspaces/:wsId/pools/:poolId/upload-links", m.Authorization, drops.List)
	v1.Delete("/workspaces/:wsId/pools/:poolId/upload-links/:linkId", m.Authorization, drops.Revoke)

	links := handlers.NewPublicLinks(app)
	v1.Use("/public-links", limiter.New(limiter.Config{Max: 30, Expiration: time.Minute}))
	v1.Get("/public-links/metadata", links.Public(false))
	v1.Get("/public-links/download", links.Public(true))
	// Never replay the one-time secret through the idempotency cache.
	v1.Post("/workspaces/:wsId/public-links", m.Authorization, links.Create)
	v1.Get("/workspaces/:wsId/public-links", m.Authorization, links.List)
	v1.Delete("/workspaces/:wsId/public-links/:linkId", m.Authorization, links.Revoke)

	v1.Get("/me", m.Authorization, h.User.Me)
	v1.Patch("/me", m.Authorization, m.Idempotency, h.User.UpdateMe)

	// Onboarding survey (one per user, upsert).
	v1.Post("/onboarding/survey", m.Authorization, m.Idempotency, h.Onboarding.Submit)

	// Providers (catalog).
	v1.Get("/providers", m.Authorization, h.Provider.List)

	// Organizations.
	v1.Post("/organizations", m.Authorization, m.Idempotency, h.Organization.Create)
	v1.Get("/organizations", m.Authorization, h.Organization.List)
	v1.Get("/organizations/:orgId", m.Authorization, h.Organization.Get)
	v1.Patch("/organizations/:orgId", m.Authorization, m.Idempotency, h.Organization.Update)
	v1.Delete("/organizations/:orgId", m.Authorization, m.Idempotency, h.Organization.Delete)

	// Organization members.
	v1.Get("/organizations/:orgId/members", m.Authorization, h.OrganizationMember.List)
	v1.Patch("/organizations/:orgId/members/:userId", m.Authorization, m.Idempotency, h.OrganizationMember.UpdateRole)
	v1.Delete("/organizations/:orgId/members/:userId", m.Authorization, m.Idempotency, h.OrganizationMember.Remove)

	// Organization invitations.
	v1.Post("/invitations/accept", m.Authorization, h.OrganizationInvitation.Accept)
	// Never cache or replay the one-time invitation secret.
	v1.Post("/organizations/:orgId/invitations", m.Authorization, h.OrganizationInvitation.Create)
	v1.Get("/organizations/:orgId/invitations", m.Authorization, h.OrganizationInvitation.List)
	v1.Patch("/organizations/:orgId/invitations/:invitationId", m.Authorization, m.Idempotency, h.OrganizationInvitation.UpdateStatus)
	v1.Delete("/organizations/:orgId/invitations/:invitationId", m.Authorization, m.Idempotency, h.OrganizationInvitation.Delete)

	// Workspaces (nested under the organization for creation/listing).
	v1.Post("/organizations/:orgId/workspaces", m.Authorization, m.Idempotency, h.Workspace.Create)
	v1.Get("/organizations/:orgId/workspaces", m.Authorization, h.Workspace.List)
	v1.Get("/workspaces/:wsId", m.Authorization, h.Workspace.Get)
	v1.Patch("/workspaces/:wsId", m.Authorization, m.Idempotency, h.Workspace.Update)
	v1.Delete("/workspaces/:wsId", m.Authorization, m.Idempotency, h.Workspace.Delete)

	// Workspace members. Adding by email may create an invitation, so this
	// route never goes through the idempotency cache (one-time token).
	v1.Get("/workspaces/:wsId/members", m.Authorization, h.WorkspaceMember.List)
	v1.Post("/workspaces/:wsId/members", m.Authorization, h.WorkspaceMember.Add)
	v1.Patch("/workspaces/:wsId/members/:userId", m.Authorization, m.Idempotency, h.WorkspaceMember.UpdateRole)
	v1.Delete("/workspaces/:wsId/members/:userId", m.Authorization, m.Idempotency, h.WorkspaceMember.Remove)

	// Storage accounts (connected provider accounts).
	v1.Post("/storage/accounts", m.Authorization, m.Idempotency, h.StorageAccount.Connect)
	// Read-only probe of unsaved credentials; bounded tighter than the
	// global limiter because each call dials a user-supplied endpoint.
	v1.Post("/storage/accounts/test-connection", m.Authorization, limiter.New(limiter.Config{
		Max:        20,
		Expiration: time.Minute,
		Next:       skipRateLimit(isDev, exemptIPs),
	}), h.StorageAccount.TestConnection)
	v1.Get("/storage/accounts", m.Authorization, h.StorageAccount.List)
	v1.Get("/storage/accounts/summary", m.Authorization, h.StorageAccount.Summary)
	v1.Get("/storage/provider-presets", m.Authorization, h.StorageAccount.ProviderPresets)
	v1.Post("/storage/provider-presets", m.Authorization, m.Idempotency, h.StorageAccount.ProviderPresets)
	v1.Get("/storage/accounts/directory", m.Authorization, h.StorageAccount.Directory)
	v1.Put("/storage/accounts/directory", m.Authorization, m.Idempotency, h.StorageAccount.Directory)
	v1.Get("/storage/accounts/:accountId", m.Authorization, h.StorageAccount.Get)
	v1.Patch("/storage/accounts/:accountId", m.Authorization, m.Idempotency, h.StorageAccount.Update)
	v1.Put("/storage/accounts/:accountId/credentials", m.Authorization, m.Idempotency, h.StorageAccount.Rotate)
	v1.Delete("/storage/accounts/:accountId", m.Authorization, m.Idempotency, h.StorageAccount.Disconnect)

	// Storage provider OAuth connect flow. The callback is invoked by the
	// provider (no bearer token); it is protected by the signed state
	// parameter instead. Refresh/Quota require a bearer token.
	v1.Post("/storage/oauth/:provider_slug/authorize", m.Authorization, m.Idempotency, h.StorageAccountOAuth.Authorize)
	v1.Get("/storage/oauth/:provider_slug/callback", h.StorageAccountOAuth.Callback)
	v1.Post("/storage/oauth/:provider_slug/confirm", h.StorageAccountOAuth.Confirm)
	v1.Post("/storage/accounts/:accountId/refresh", m.Authorization, m.Idempotency, h.StorageAccountOAuth.Refresh)
	v1.Get("/storage/accounts/:accountId/quota", m.Authorization, h.StorageAccountOAuth.Quota)

	// S3-compatible gateway management (SigV4 access keys and bucket
	// mappings). Creation/revocation requires org owner or admin.
	v1.Get("/s3/config", m.Authorization, func(c fiber.Ctx) error {
		return dtos.OK(c, app.Config.S3.PublicGateway())
	})
	v1.Post("/workspaces/:wsId/s3/credentials", m.Authorization, m.Idempotency, h.S3Gateway.CreateCredential)
	v1.Get("/workspaces/:wsId/s3/credentials", m.Authorization, h.S3Gateway.ListCredentials)
	v1.Delete("/workspaces/:wsId/s3/credentials/:credentialId", m.Authorization, m.Idempotency, h.S3Gateway.RevokeCredential)
	v1.Post("/workspaces/:wsId/s3/buckets", m.Authorization, m.Idempotency, h.S3Gateway.CreateBucket)
	v1.Get("/workspaces/:wsId/s3/buckets", m.Authorization, h.S3Gateway.ListBuckets)
	v1.Delete("/workspaces/:wsId/s3/buckets/:bucketId", m.Authorization, m.Idempotency, h.S3Gateway.DeleteBucket)
	v1.Get("/workspaces/:wsId/s3/recent-files", m.Authorization, h.S3Gateway.RecentFiles)

	// Connect flow: another app gets its own bucket. Codes and secrets are
	// shown once, so these routes skip the idempotency cache.
	v1.Get("/connect/app", m.Authorization, h.S3Gateway.ConnectApp)
	v1.Post("/connect/authorize", m.Authorization, h.S3Gateway.ConnectAuthorize)
	v1.Post("/connect/token", limiter.New(limiter.Config{
		Max:        30,
		Expiration: time.Minute,
		Next:       skipRateLimit(isDev, exemptIPs),
	}), h.S3Gateway.ConnectToken)

	registerDrive701(v1, app)
	registerDrive702(v1, app)
	registerDrive703(v1, app)
	registerDrive704(v1, app)
	registerVirtualPools(v1, app)
	handlers.RegisterVirtualPools(v1, app, m.Authorization)
	registerPoolFiles(v1, app)
	registerPoolStats(v1, app)
	registerPools(v1, app)
	registerPoolUploads(v1, app)
	h.Collection.Register(v1, m.Authorization)
	h.S3Gateway.RegisterCapacity(v1, m.Authorization)
	h.S3Gateway.RegisterCleanup(v1, m.Authorization)
	h.S3Gateway.RegisterTransfer(v1, m.Authorization)
	h.S3Gateway.RegisterBalance(v1, m.Authorization)
	handlers.RegisterCapacitySampler(r, app)
	handlers.RegisterVirtualSweeper(r, app)
	handlers.StartBalance(r, app)

	v1.Get("/workspaces/:wsId/drive", m.Authorization, h.S3Gateway.Drive)
	v1.Get("/workspaces/:wsId/drive/search", m.Authorization, h.S3Gateway.DriveSearch)
	v1.Get("/workspaces/:wsId/drive/categories", m.Authorization, h.S3Gateway.DriveCategories)
	v1.Get("/workspaces/:wsId/drive/categories/status", m.Authorization, h.S3Gateway.DriveCategoryStatus)
	v1.Get("/workspaces/:wsId/drive/categories/history", m.Authorization, h.S3Gateway.DriveCategoryHistory)
	v1.Post("/workspaces/:wsId/drive/categories/control", m.Authorization, h.S3Gateway.DriveCategoryControl)
	handlers.RegisterCategoryStorage(r, v1, app, m.Authorization)
	v1.Patch("/workspaces/:wsId/drive/:accountId/restore", m.Authorization, h.S3Gateway.DriveAction("restore"))
	v1.Patch("/workspaces/:wsId/drive/:accountId/star", m.Authorization, h.S3Gateway.DriveStar)
	v1.Get("/workspaces/:wsId/drive/:accountId/download", m.Authorization, h.S3Gateway.DriveAction("download"))
	// <video> cannot send a bearer token; the signed URL carries the identity.
	v1.Get("/workspaces/:wsId/drive/:accountId/media-url", m.Authorization, h.S3Gateway.DriveMediaURL)
	v1.Get("/workspaces/:wsId/drive/:accountId/media", handlers.MediaAuthorization(app.Config.App.Secret), h.S3Gateway.DriveAction("download"))
	v1.Put("/workspaces/:wsId/drive/:accountId/upload", m.Authorization, h.S3Gateway.DriveAction("upload"))
	h.S3Gateway.RegisterDriveUploads(r, v1, m.Authorization)
	v1.Post("/workspaces/:wsId/drive/:accountId/folder", m.Authorization, h.S3Gateway.DriveAction("folder"))
	v1.Patch("/workspaces/:wsId/drive/:accountId/rename", m.Authorization, h.S3Gateway.DriveAction("rename"))
	v1.Patch("/workspaces/:wsId/drive/:accountId/move", m.Authorization, h.S3Gateway.DriveAction("move"))
	v1.Delete("/workspaces/:wsId/drive/:accountId/trash", m.Authorization, h.S3Gateway.DriveAction("trash"))
	v1.Delete("/workspaces/:wsId/drive/:accountId/delete", m.Authorization, h.S3Gateway.DriveAction("delete"))
}
