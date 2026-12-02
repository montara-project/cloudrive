import { createFileRoute } from '@tanstack/react-router'

import { META_URL } from '@/lib/meta'
import { source } from '@/lib/source'

function buildSitemap(): string {
  const entries = source.getPages().map((page) => {
    const path = page.slugs.length ? `/${page.slugs.join('/')}` : '/'
    return `<url><loc>${META_URL}${path}</loc></url>`
  })

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    entries.join('\n') +
    `\n</urlset>\n`
  )
}

export const Route = createFileRoute('/sitemap.xml')({
  server: {
    handlers: {
      GET: () =>
        new Response(buildSitemap(), {
          headers: { 'content-type': 'application/xml; charset=utf-8' },
        }),
    },
  },
})
