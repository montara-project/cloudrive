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

# Rewrite on every start, including a switch back to internal mode.
if [ "${S3_GATEWAY_MODE:-internal}" = public ]; then
  cp /etc/nginx/s3.conf /etc/nginx/conf.d/s3.conf
else
  printf '%s\n' 'server { listen 9001; access_log off; return 403; }' > /etc/nginx/conf.d/s3.conf
fi
