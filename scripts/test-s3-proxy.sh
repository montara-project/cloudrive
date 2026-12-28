#!/usr/bin/env bash
# Smoke-test a built web image without DNS, a backend or access keys.
set -euo pipefail
docker run --rm -i --entrypoint sh "${1:-cloudrive-web:latest}" -eu <<'CHECK'
render=/docker-entrypoint.d/40-cloudrive-env.sh
conf=/etc/nginx/conf.d/s3.conf
export S3_GATEWAY_MODE=public S3_PROXY_LISTEN_PORT=9012
export S3_PUBLIC_ENDPOINT=https://objects.example.org/ S3_INTERNAL_ENDPOINT=http://storage:9123/
"$render"
nginx -t
grep -Fq 'server_name objects.example.org;' "$conf"
grep -Fq 'set $gateway http://storage:9123;' "$conf"
grep -Fq 'proxy_pass $gateway$request_uri;' "$conf"
grep -Fq 'listen 9012;' "$conf"

reject() {
  if env "$1" "$render" 2>/dev/null; then
    echo "Unexpectedly accepted $1" >&2
    exit 1
  fi
}
reject 'S3_PUBLIC_ENDPOINT=https://example.org;'
reject 'S3_PUBLIC_ENDPOINT=https://user@example.org'
reject 'S3_INTERNAL_ENDPOINT=http://store:99999'
reject 'S3_INTERNAL_ENDPOINT=http://store/bucket'
reject 'S3_PROXY_LISTEN_PORT=3000'

S3_GATEWAY_MODE=internal "$render"
nginx -t
grep -Fq 'return 403;' "$conf"
if grep -q proxy_pass "$conf"; then exit 1; fi
CHECK
