import type { ReactNode } from 'react'

import { createRootRoute, HeadContent, Outlet, Scripts } from '@tanstack/react-router'
import { RootProvider } from 'fumadocs-ui/provider/tanstack'

import { rootHead } from '@/lib/meta'
import appCss from '@/styles/app.css?url'

export const Route = createRootRoute({
  head: () => {
    const base = rootHead()
    return {
      ...base,
      links: [{ rel: 'stylesheet', href: appCss }, ...base.links],
    }
  },
  component: RootComponent,
})

function RootComponent() {
  return (
    <RootDocument>
      <RootProvider>
        <Outlet />
      </RootProvider>
    </RootDocument>
  )
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body className="flex min-h-svh flex-col">
        {children}
        <Scripts />
      </body>
    </html>
  )
}
