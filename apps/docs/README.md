# Cloudrive docs (`@cloudrive/docs`)

Documentation site for Cloudrive (`docs.cloudrive.us.ci`), built with [Fumadocs](https://fumadocs.dev) + TanStack Start and deployed to Cloudflare Workers via `cf`.

```sh
bun run dev:docs                             # http://localhost:3001
bun run --filter @cloudrive/docs typecheck   # tsc --noEmit
bun run build:docs                           # vite build (prerender + SSR worker)
bun run deploy:docs                          # build & deploy to Cloudflare Workers
```

| File                       | Role                                                  |
| -------------------------- | ----------------------------------------------------- |
| `vite.config.ts`           | Fumadocs MDX + Tailwind + Cloudflare + TanStack Start |
| `cloudflare.config.ts`     | Cloudflare Workers config (`cloudrive-docs`)          |
| `src/lib/source.ts`        | `defineDocs()` + `loader()` over `content/docs`       |
| `src/routes/index.tsx`     | Root docs page (`/`)                                  |
| `src/routes/$.tsx`         | Catch-all docs pages (`/*`)                           |
| `src/routes/api/search.ts` | Fumadocs search endpoint (`/api/search`)              |
| `src/components/mdx.tsx`   | MDX components                                        |
