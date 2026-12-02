# syntax=docker/dockerfile:1

# The build stage runs on the builder's own architecture and cross-compiles,
# so a multi-platform image needs no emulation.
#   docker build -f apps/api/deploy/Dockerfile -t cloudrive-api apps/api
FROM --platform=$BUILDPLATFORM golang:1.27-alpine AS build
WORKDIR /src

COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download

COPY . .
ARG TARGETOS TARGETARCH
# VERSION is the release tag (set by release.yml); exposed on /health.
ARG VERSION=dev
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
    go build -trimpath -ldflags="-s -w -X cloudrive/api/internal/app.Version=${VERSION}" -o /out/ ./cmd/api ./cmd/migrate \
    && mkdir -p /out/tmp

# Static image with CA certificates and tzdata, no shell, running as nonroot.
FROM gcr.io/distroless/static-debian12:nonroot
LABEL author="masb0ymas"
LABEL name="cloudrive-api"

WORKDIR /app

# The SQL migrations are embedded in the binaries; the API reads ./templates
# (email HTML), serves ./public, and stages S3 multipart uploads under ./tmp
# (or /tmp when S3_STAGING_DIR is unset).
COPY --from=build /out/api /out/migrate ./
COPY --from=build --chown=65532:65532 /out/tmp ./tmp
COPY templates ./templates
COPY public ./public

# 8080 = REST API; 9000 = S3-compatible gateway (enabled via S3_API_PORT)
EXPOSE 8080 9000
ENTRYPOINT ["/app/api"]
