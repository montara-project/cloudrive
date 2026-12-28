import { Separator } from '@cloudrive/shared/ui'
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@cloudrive/shared/ui'
import { useRouterState } from '@tanstack/react-router'
import { Command } from 'lucide-react'
import React from 'react'

import { PoolUploadProvider } from '@/components/block/pools/pool-upload-provider'
import { PoolUploads } from '@/components/block/pools/pool-uploads'
import GlobalSearch from '@/components/layout/global-search'
import HeaderActions from '@/components/layout/header-actions'
import { useSession } from '@/hooks/use-session'
import { useSyncFeed } from '@/hooks/use-sync-monitor'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import { SyncStatuses } from '../indexing-status'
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
  const { wsId } = useWorkspaceContext()
  const { data: session } = useSession()
  const monitor = useSyncFeed(wsId)
  const statuses = React.useMemo(
    () => new Map(monitor?.accounts.map((a) => [a.account_id, a.status])),
    [monitor]
  )
  const [searchOpen, setSearchOpen] = React.useState(false)
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const drive = pathname.replace(/\/$/, '') === '/drive'
  const segment = pathname.split('/')[1] ?? ''
  const title =
    segment === 'storage-manager'
      ? 'Storage Manager'
      : segment === 'pools'
        ? 'Storage Pools'
        : segment.charAt(0).toUpperCase() + segment.slice(1)

  return (
    // A different user must never inherit files queued by the previous one.
    <PoolUploadProvider key={session?.user.id}>
      <SidebarProvider
        defaultOpen={window.matchMedia('(min-width: 1024px)').matches}
        style={
          {
            // The org rail (icon width + 1px border) is carved out of the shell
            // width, so the main sidebar gets the full 18rem the design calls for.
            '--sidebar-width': drive ? '15.5rem' : 'calc(18rem + var(--sidebar-width-icon) + 1px)',
          } as React.CSSProperties
        }
      >
        <SyncStatuses.Provider value={statuses}>
          <AppSidebar onSearch={() => setSearchOpen(true)} />
        </SyncStatuses.Provider>
        <GlobalSearch open={searchOpen} setOpen={setSearchOpen} />
        {/* min-w-0: the inset is a flex item of the shell row — without it,
          wide fixed-width children (scrollable strips, data grids) block the
          shrink and push the whole row past the viewport.
          The mobile inset tracks browser controls with dvh. The scrollbar
          starts below the top bar instead of beside it. */}
        <SidebarInset className="h-svh min-w-0 overflow-hidden max-md:h-dvh">
          <header
            className={`@container/topbar z-10 flex shrink-0 items-center gap-[8px] border-b bg-background ${drive ? 'min-h-[48px] px-[8px] md:px-4' : 'h-16 px-4'}`}
          >
            <SidebarTrigger aria-label="Toggle sidebar" className="-ml-1 max-md:size-[44px]" />
            <Separator
              orientation="vertical"
              className="mr-[8px] data-[orientation=vertical]:h-4"
            />
            {drive ? (
              <button
                type="button"
                aria-label="Command palette"
                aria-keyshortcuts="Control+k Meta+k"
                title="Command palette (Ctrl/⌘ K)"
                onClick={() => setSearchOpen(true)}
                className="flex h-8 items-center gap-2 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground max-md:size-[44px] max-md:justify-center @max-lg/topbar:size-[44px] @max-lg/topbar:p-0 @max-lg/topbar:justify-center"
              >
                <Command className="size-4" />
                <span className="hidden @lg/topbar:inline">Commands</span>
                <kbd className="hidden rounded border px-1 text-xs @lg/topbar:inline">
                  {navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'} K
                </kbd>
              </button>
            ) : (
              <span
                className={
                  segment === 'categories'
                    ? 'truncate text-sm font-medium @max-[16rem]/topbar:hidden'
                    : 'truncate text-sm font-medium'
                }
              >
                {title}
              </span>
            )}
            <HeaderActions showMobileTheme={drive} />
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
                drive ? 'flex min-h-full min-w-0 flex-col gap-3 p-[12px] md:p-4' : CONTAINER
              }
            >
              {children}
            </div>
          </div>
          <PoolUploads />
        </SidebarInset>
      </SidebarProvider>
    </PoolUploadProvider>
  )
}
