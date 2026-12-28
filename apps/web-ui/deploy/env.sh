#!/bin/sh
# Runs from /docker-entrypoint.d before nginx starts: writes the runtime config
# the SPA reads from /env.js (src/config/env.ts), so the image is built once
# and API_URL / MAIN_URL are set per deployment through the container env.
set -eu

for v in "${API_URL:-}" "${MAIN_URL:-}"; do
  case "$v" in
    *[\"\\\<\>\'\`]* | *[[:space:]]*)
      echo "env.sh: API_URL / MAIN_URL contain characters not allowed in a URL" >&2
      exit 1
      ;;
  esac
done

printf 'window.__ENV__ = { API_URL: "%s", MAIN_URL: "%s" }\n' "${API_URL:-}" "${MAIN_URL:-}" \
  > /usr/share/nginx/html/env.js

# Only substitute validated values. Nginx variables such as $request_uri must
# survive rendering unchanged so that the S3 signature still matches.
invalid_s3() {
  echo "Invalid $1 in S3 gateway settings" >&2
  exit 1
}

valid_port() {
  case "$1" in
    ''|0*|*[!0-9]*|??????*) return 1 ;;
  esac
  [ "$1" -le 65535 ]
}

valid_origin() {
  # DNS name or IPv4, optionally with a port. No paths, wildcards or userinfo.
  case "$1" in
    ''|*[!a-zA-Z0-9.:-]*) return 1 ;;
    *:*) valid_port "${1#*:}" || return 1 ;;
  esac
  printf '%s\n' "${1%%:*}" | grep -Eq '^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)*$'
}

export S3_PROXY_LISTEN_PORT="${S3_PROXY_LISTEN_PORT:-9001}"
valid_port "$S3_PROXY_LISTEN_PORT" && [ "$S3_PROXY_LISTEN_PORT" != 3000 ] || invalid_s3 S3_PROXY_LISTEN_PORT
conf=/etc/nginx/conf.d/s3.conf
if [ "${S3_GATEWAY_MODE:-internal}" = public ]; then
  public=${S3_PUBLIC_ENDPOINT:-}
  origin=${S3_INTERNAL_ENDPOINT:-}
  case "$public" in https://*) ;; *) invalid_s3 S3_PUBLIC_ENDPOINT ;; esac
  case "$origin" in http://*) ;; *) invalid_s3 S3_INTERNAL_ENDPOINT ;; esac
  public=${public%/}
  public=${public#https://}
  origin=${origin%/}
  valid_origin "$public" || invalid_s3 S3_PUBLIC_ENDPOINT
  valid_origin "${origin#http://}" || invalid_s3 S3_INTERNAL_ENDPOINT
  export S3_SERVER_NAME="${public%%:*}" S3_ORIGIN="$origin"
  envsubst '${S3_SERVER_NAME} ${S3_ORIGIN} ${S3_PROXY_LISTEN_PORT}' < /etc/nginx/s3.conf > "$conf"
else
  printf 'server { listen %s; access_log off; return 403; }\n' "$S3_PROXY_LISTEN_PORT" > "$conf"
fi
