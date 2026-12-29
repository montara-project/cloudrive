import { SidebarInset, SidebarProvider, SidebarTrigger } from '@cloudrive/shared/ui'
import { useRouterState } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { useQueryState } from 'nuqs'
import React from 'react'

import { PoolUploadProvider } from '@/components/block/pools/pool-upload-provider'
import { PoolUploads } from '@/components/block/pools/pool-uploads'
import GlobalSearch from '@/components/layout/global-search'
import HeaderActions from '@/components/layout/header-actions'
import { useSession } from '@/hooks/use-session'
import { useSyncFeed } from '@/hooks/use-sync-monitor'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import { SyncStatuses } from '../indexing-status'
import { ShellTitle } from '../page-header'
import AppSidebar from './app-sidebar'

interface SidebarLayoutProps {
  children: React.ReactNode
}

// Unified navigation width (60px rail + 277px panel) and 68px top bar across workspace routes.
export default function SidebarLayout({ children }: SidebarLayoutProps) {
  const { wsId, workspace } = useWorkspaceContext()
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
    segment === 's3'
      ? 'S3'
      : segment === 'virtual-drives'
        ? 'Virtual Drives'
        : segment === 'storage-manager'
          ? 'Storage Manager'
          : segment === 'pools'
            ? 'Storage Pools'
            : segment === 'storage'
              ? 'Accounts'
              : segment.charAt(0).toUpperCase() + segment.slice(1)
  const [tab] = useQueryState('tab')
  const profile = segment === 'settings' && (!tab || tab === 'profile' || tab === 'account')
  const breadcrumbTitle = profile ? 'Profile' : drive ? 'All Files' : title

  return (
    // A different user must never inherit files queued by the previous one.
    <PoolUploadProvider key={session?.user.id}>
      <SidebarProvider
        defaultOpen={window.matchMedia('(min-width: 1024px)').matches}
        style={
          {
            '--sidebar-width': '21.0625rem',
            '--sidebar-width-icon': '3.75rem',
          } as React.CSSProperties
        }
      >
        <SyncStatuses.Provider value={statuses}>
          <AppSidebar onSearch={() => setSearchOpen(true)} />
        </SyncStatuses.Provider>
        <SidebarInset className="h-svh min-w-0 overflow-hidden max-md:h-dvh">
          <header className="relative z-30 flex h-[68px] shrink-0 items-center gap-3 border-b border-[#E2E8F0] bg-white px-3 md:px-6 dark:border-[#243248] dark:bg-[#131B2B]">
            <div className="flex min-w-0 items-center gap-2.5">
              <SidebarTrigger
                aria-label="Toggle sidebar"
                className="-ml-1 size-9 rounded-[10px] text-[#344963] hover:bg-[#F0F5FA] hover:text-[#14243C] max-md:size-11 [&_svg]:opacity-100! dark:text-[#CBD5E1] dark:hover:bg-[#192438] dark:hover:text-[#EEF2F7]"
              />
              <nav
                aria-label="Breadcrumb"
                className="flex min-w-0 items-center gap-1.5 font-nunito"
              >
                {profile ? (
                  <div className="hidden items-center gap-2 text-[14.5px] font-semibold text-[#526781] sm:flex dark:text-[#9fb0c9]">
                    Settings <ChevronRight className="size-3.5" /> Account{' '}
                    <ChevronRight className="size-3.5" />
                  </div>
                ) : (
                  workspace?.name && (
                    <>
                      <span className="hidden max-w-[160px] truncate text-[14px] font-semibold text-[#536881] sm:inline dark:text-[#9FB0C9]">
                        {workspace.name}
                      </span>
                      <ChevronRight
                        className="hidden size-3.5 shrink-0 text-[#5B7089] sm:inline dark:text-[#8FA3BF]"
                        aria-hidden="true"
                      />
                    </>
                  )
                )}
                <span className="truncate text-[14.5px] font-extrabold text-[#14243C] max-sm:text-[14px] dark:text-[#EEF2F7]">
                  {breadcrumbTitle}
                </span>
              </nav>
            </div>

            <div
              data-profile={profile || undefined}
              className="flex min-w-0 flex-1 items-center justify-end md:justify-center md:px-4 min-[1440px]:data-profile:mr-[120px]"
            >
              <GlobalSearch open={searchOpen} setOpen={setSearchOpen} />
            </div>

            <HeaderActions showMobileTheme={drive} profile={profile} />
          </header>
          {/* main.tsx resets this element on navigation; the id lets the router
            restore its position on back/forward. */}
          <div
            id="app-main"
            data-scroll-restoration-id="app-main"
            className="scrollbar-seamless min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]"
          >
            <div className="core-workspace mx-auto flex min-h-full w-full min-w-0 flex-col p-3 md:p-5">
              <ShellTitle.Provider value={drive ? '' : title}>{children}</ShellTitle.Provider>
            </div>
          </div>
          <PoolUploads />
        </SidebarInset>
      </SidebarProvider>
    </PoolUploadProvider>
  )
}
