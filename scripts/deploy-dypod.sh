#!/usr/bin/env bash
# Deploy the local working tree to Dokploy on dypod (project Personal, service "cloudrive").
#   scripts/deploy-dypod.sh
# Builds both images here, loads them into dypod's Docker over ssh, then has Dokploy
# redeploy scripts/dypod-compose.yml. The Dokploy API key never leaves dypod.
set -euo pipefail
cd "$(dirname "$0")/.."

HOST=${DYPOD_HOST:-dypod}
VERSION=$(git describe --tags --always --dirty 2>/dev/null || echo dev)

echo "==> build ($VERSION)"
docker build -q -f apps/api/deploy/Dockerfile --build-arg VERSION="$VERSION" -t cloudrive-api:latest apps/api
docker build -q -f apps/web-ui/deploy/Dockerfile -t cloudrive-web:latest .

echo "==> load images into $HOST"
docker save cloudrive-api:latest cloudrive-web:latest | gzip | ssh "$HOST" 'gunzip | docker load'

echo "==> deploy through Dokploy"
ssh "$HOST" "sudo env COMPOSE_B64=$(base64 -w0 scripts/dypod-compose.yml) python3 -" <<'PY'
import base64, json, os, secrets, sys, time, urllib.request as u

cfg = dict(l.strip().split("=", 1) for l in open("/etc/dokploy/secrets/api.env") if "=" in l)
url, key = cfg["DOKPLOY_API_URL"].strip("\"'").rstrip("/"), cfg["DOKPLOY_API_KEY"].strip("\"'")

def api(path, data=None):
    r = u.Request(url + "/api/" + path, data=json.dumps(data).encode() if data else None,
                  headers={"x-api-key": key, "content-type": "application/json"})
    body = u.urlopen(r, timeout=60).read()
    return json.loads(body) if body else None

env = next(e for p in api("project.all") if p["name"] == "Personal" for e in p["environments"])
cid = next((c["composeId"] for c in env["compose"] if c["name"] == "cloudrive"), None)
if not cid:
    cid = api("compose.create", dict(name="cloudrive", appName="cloudrive", composeType="docker-compose",
                                     environmentId=env["environmentId"]))["composeId"]

update = dict(composeId=cid, sourceType="raw", composeFile=base64.b64decode(os.environ["COMPOSE_B64"]).decode())
if not (api("compose.one?composeId=" + cid).get("env") or "").strip():
    # First deploy only: secrets are generated here and never rotated by a redeploy.
    update["env"] = "\n".join([
        "POSTGRES_USER=cloudrive", "POSTGRES_DB=cloudrive",
        "POSTGRES_PASSWORD=" + secrets.token_hex(24),
        "APP_SECRET=" + secrets.token_urlsafe(48),
        "STORAGE_CREDENTIALS_KEYS=v1:" + base64.b64encode(secrets.token_bytes(32)).decode(),
        "SUPER_USER=mahdyarief@gmail.com:" + secrets.token_urlsafe(18),
        "WEB_URL=https://cloudrive.nimb.us.ci", "CORS_ALLOWED_ORIGINS=https://cloudrive.nimb.us.ci",
        "AUTH_BASE_URL=https://cloudrive-api.nimb.us.ci", "API_URL=https://cloudrive-api.nimb.us.ci",
        "TRUSTED_PROXIES=10.0.0.0/8,172.16.0.0/12,192.168.0.0/16",  # Traefik on dokploy-network
        "TURNSTILE_ENABLED=false",
        # The API refuses to boot without these; placeholders until a real Resend key is set,
        # so no email (verification, password reset) is sent.
        "RESEND_API_KEY=re_placeholder_not_set", "RESEND_FROM_EMAIL=cloudrive@localhost",
    ])
api("compose.update", update)
api("compose.deploy", dict(composeId=cid))

for _ in range(90):
    time.sleep(2)
    status = api("compose.one?composeId=" + cid)["composeStatus"]
    if status in ("done", "error"):
        break
print("dokploy status:", status)
if status != "done":
    sys.exit("deploy failed: see the deployment log of 'cloudrive' in Dokploy")

for name, probe in (("api", "http://127.0.0.1:18091/health"), ("web", "http://127.0.0.1:18090/")):
    for _ in range(30):
        try:
            print(name, u.urlopen(probe, timeout=5).status, probe)
            break
        except Exception as e:
            err = e
            time.sleep(2)
    else:
        sys.exit(f"{name} not healthy at {probe}: {err}")
PY
