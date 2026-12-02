import { defineConfig, defineWorker } from 'cf/config'

export default defineConfig({
  worker: defineWorker({
    name: 'cloudrive-docs',
    entrypoint: '@tanstack/react-start/server-entry',
    compatibilityDate: '2026-09-29',
    compatibilityFlags: ['nodejs_compat'],
    assets: { htmlHandling: 'drop-trailing-slash', notFoundHandling: 'none' },
    observability: {
      enabled: true,
    },
    cache: {
      enabled: true,
    },
    workersDev: false,
    previewUrls: false,
    domains: ['docs.cloudrive.id', 'docs.cloudrive.us.ci'],
  }),
})
