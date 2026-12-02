// Runtime config, read by src/config/env.ts before the app boots. The nginx
// image overwrites this file at container start from the API_URL and MAIN_URL
// env vars (deploy/env.sh). Empty in dev: both then come from .env.
window.__ENV__ = {}
