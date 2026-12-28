import tailwindcss from '@tailwindcss/vite'
import { devtools } from '@tanstack/devtools-vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { cpSync } from 'node:fs'
import { defineConfig } from 'vite'

// The Go API owns /v1 and /health; override the target when the API is not on :8080.
const apiTarget = process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:8080'

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  // API_URL and MAIN_URL are runtime config in the nginx image
  // (deploy/env.sh); expose them from .env in dev too, without the VITE_ prefix.
  envPrefix: ['VITE_', 'API_URL', 'MAIN_URL'],
  plugins: [
    {
      name: 'pdf-resources',
      apply: 'build',
      writeBundle({ dir }) {
        if (dir)
          for (const folder of ['cmaps', 'standard_fonts', 'wasm'])
            cpSync('node_modules/pdfjs-dist/' + folder, dir + '/pdf-resources/' + folder, {
              recursive: true,
              filter: (path) => !path.includes('quickjs'),
            })
      },
    },
    devtools(),
    tailwindcss(),
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    viteReact(),
  ],
  server: {
    proxy: {
      '/v1': { target: apiTarget, changeOrigin: true },
      '/health': { target: apiTarget, changeOrigin: true },
    },
  },
})

export default config
