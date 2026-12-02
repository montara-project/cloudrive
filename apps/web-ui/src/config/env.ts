import { createEnv } from '@t3-oss/env-core'
import { z } from 'zod'

declare global {
  interface Window {
    /** Runtime config from /env.js, written by the nginx image at container start. */
    __ENV__?: { API_URL?: string; MAIN_URL?: string }
  }
}

const parsed = createEnv({
  /*
   * Client-side environment variables. This app is a Vite SPA, there is no
   * server bundle here. Vite only inlines vars prefixed with VITE_ into the
   * client build.
   */
  clientPrefix: 'VITE_',
  client: {
    VITE_TURNSTILE_SITE_KEY: z.string().optional(),
  },
  runtimeEnv: import.meta.env,
  emptyStringAsUndefined: true,
})

// API_URL and MAIN_URL are read at runtime: in the nginx image from the
// container env (via /env.js, see deploy/env.sh), in dev from .env
// (vite.config.ts envPrefix).
const runtimeUrl = (key: 'API_URL' | 'MAIN_URL') =>
  z
    .url()
    .optional()
    .parse(window.__ENV__?.[key] || import.meta.env[key] || undefined)

export const env = {
  ...parsed,
  // An empty API_URL means "same as the page origin" (dev proxies /v1); set it
  // for split-origin deployments (e.g. https://api.cloudrive.us.ci).
  API_URL: runtimeUrl('API_URL') || window.location.origin,
  MAIN_URL: runtimeUrl('MAIN_URL') || 'https://cloudrive.us.ci',
}
