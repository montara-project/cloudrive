import { notFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'

import { source } from '@/lib/source'

const serverLoader = createServerFn({ method: 'GET' })
  .validator((input: { slugs: string[] }) => input)
  .handler(async ({ data }) => {
    const page = source.getPage(data.slugs)
    if (!page) throw notFound()

    return {
      path: page.path,
      urlPath: data.slugs.length ? `/${data.slugs.join('/')}` : '/',
      title: page.data.title,
      description: page.data.description ?? undefined,
      pageTree: await source.serializePageTree(source.getPageTree()),
    }
  })

export function fetchDocsPage(slugs: string[]) {
  return serverLoader({ data: { slugs } })
}
