import { createEnv } from '@t3-oss/env-core'
import { z } from 'zod'

const parsed = createEnv({
  /*
   * Client-side environment variables. This app is a Vite SPA, there is no
   * server bundle here. Vite only inlines vars prefixed with VITE_ into the
   * client build.
   */
  clientPrefix: 'VITE_',
  client: {
    VITE_API_URL: z.url().optional(),
    VITE_MAIN_URL: z.url().optional(),
    VITE_TURNSTILE_SITE_KEY: z.string().optional(),
  },
  runtimeEnv: import.meta.env,
  emptyStringAsUndefined: true,
})

// An empty VITE_API_URL means "same as the page origin" (dev proxies /v1);
// set it for split-origin deployments (e.g. https://api.cloudrive.us.ci).
export const env = {
  ...parsed,
  VITE_API_URL: parsed.VITE_API_URL || window.location.origin,
  VITE_MAIN_URL: parsed.VITE_MAIN_URL || 'https://cloudrive.us.ci',
}
