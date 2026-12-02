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
