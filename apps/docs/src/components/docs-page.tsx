import { notFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { useFumadocsLoader } from 'fumadocs-core/source/client'
import { DocsLayout } from 'fumadocs-ui/layouts/docs'
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from 'fumadocs-ui/layouts/docs/page'
import { Suspense } from 'react'

import { useMDXComponents } from '@/components/mdx'
import { baseOptions } from '@/lib/layout.shared'
import { docs, source } from '@/lib/source'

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

function Content({ path }: { path: string }) {
  const page = docs.getPage(path)
  if (!page) throw new Error(`unknown page: ${path}`)

  const MDX = page.body

  return (
    <DocsPage toc={page.toc}>
      <DocsTitle>{page.title}</DocsTitle>
      {page.description && <DocsDescription>{page.description}</DocsDescription>}
      <DocsBody>
        <MDX components={useMDXComponents()} />
      </DocsBody>
    </DocsPage>
  )
}

export function DocsPageView({ data }: { data: Awaited<ReturnType<typeof fetchDocsPage>> }) {
  const d = useFumadocsLoader(data)

  return (
    <DocsLayout {...baseOptions()} tree={d.pageTree}>
      <Suspense fallback={null}>
        <Content path={d.path} />
      </Suspense>
    </DocsLayout>
  )
}
