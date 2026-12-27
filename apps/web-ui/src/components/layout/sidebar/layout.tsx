import { Separator } from '@cloudrive/shared/ui'
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@cloudrive/shared/ui'
import { useRouterState } from '@tanstack/react-router'
import React from 'react'

import HeaderActions from '@/components/layout/header-actions'

import AppSidebar from './app-sidebar'

interface SidebarLayoutProps {
  children: React.ReactNode
}

/**
 * One content container for every page, sized like the dashboard: centred,
 * capped at max-w-360, with the same padding and section gap. `min-h-full`
 * keeps short pages filling the scroll body, so flexed footers still sit at
 * the bottom.
 */
const CONTAINER =
  'mx-auto flex min-h-full w-full min-w-0 max-w-360 flex-1 flex-col gap-5 p-4 md:gap-6 md:p-6'

/**
 * The app shell: sidebar plus a fixed top bar (sidebar toggle, page name,
 * HeaderActions; h-16 to line up with the sidebar headers) over one scrolling
 * content area. Each page still renders PageHeader (title, page actions)
 * inside it.
 */
export default function SidebarLayout({ children }: SidebarLayoutProps) {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const segment = pathname.split('/')[1] ?? ''
  const title = segment.charAt(0).toUpperCase() + segment.slice(1)
  const inSettings = pathname === '/settings' || pathname.startsWith('/settings/')

  return (
    <SidebarProvider
      defaultOpen={window.matchMedia('(min-width: 1024px)').matches}
      style={
        {
          // The org rail (icon width + 1px border) is carved out of the shell
          // width, so the main sidebar gets the full 18rem the design calls for.
          '--sidebar-width': 'calc(18rem + var(--sidebar-width-icon) + 1px)',
        } as React.CSSProperties
      }
    >
      <AppSidebar />
      {/* min-w-0: the inset is a flex item of the shell row — without it,
          wide fixed-width children (scrollable strips, data grids) block the
          shrink and push the whole row past the viewport.
          h-svh + overflow-hidden: only #app-main scrolls, so its scrollbar
          starts below the top bar instead of beside it. */}
      <SidebarInset className="h-svh min-w-0 overflow-hidden">
        <header className="z-10 flex h-16 shrink-0 items-center gap-2 border-b bg-background px-4">
          <SidebarTrigger aria-label="Toggle sidebar" className="-ml-1 max-md:size-11" />
          <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
          <span className="truncate text-sm font-medium">{title}</span>
          <HeaderActions />
        </header>
        {/* main.tsx resets this element on navigation; the id lets the router
            restore its position on back/forward. */}
        <div
          id="app-main"
          data-scroll-restoration-id="app-main"
          className="scrollbar-seamless min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]"
        >
          <div
            className={
              inSettings
                ? 'mx-auto flex min-h-full w-full min-w-0 max-w-[1288px] flex-1 flex-col'
                : CONTAINER
            }
          >
            {children}
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
