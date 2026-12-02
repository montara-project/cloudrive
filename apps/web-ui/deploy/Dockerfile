# syntax=docker/dockerfile:1

# The web-ui SPA on nginx. Build from the repo root, since the app needs the
# workspace (packages/shared) and the root lockfile:
#   docker build -f apps/web-ui/deploy/Dockerfile --build-arg VITE_API_URL=https://api.cloudrive.us.ci .

FROM oven/bun:1.4-alpine AS build
WORKDIR /src

# Every workspace manifest must be present for a frozen install of the graph.
COPY package.json bun.lock bunfig.toml ./
COPY apps/web-ui/package.json apps/web-ui/
COPY apps/main-web/package.json apps/main-web/
COPY apps/api/package.json apps/api/
COPY apps/docs/package.json apps/docs/
COPY packages/shared/package.json packages/shared/
# No git in the build context: skip husky's prepare hook.
ENV HUSKY=0
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile --filter @cloudrive/web-ui

COPY packages/shared packages/shared
COPY apps/web-ui apps/web-ui

# Vite inlines VITE_* into the public bundle: never pass secrets here.
ARG VITE_API_URL
ARG VITE_MAIN_URL
ARG VITE_TURNSTILE_SITE_KEY
ENV VITE_API_URL=$VITE_API_URL VITE_MAIN_URL=$VITE_MAIN_URL VITE_TURNSTILE_SITE_KEY=$VITE_TURNSTILE_SITE_KEY
RUN bun run --filter @cloudrive/web-ui build

# Static files only, as a non-root user on port 3000.
FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY apps/web-ui/deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/apps/web-ui/dist /usr/share/nginx/html

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO /dev/null http://127.0.0.1:3000/ || exit 1
