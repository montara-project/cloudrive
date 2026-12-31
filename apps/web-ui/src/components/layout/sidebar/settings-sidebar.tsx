import { cn, formatBytes } from '@cloudrive/shared/lib'
import {
  useSidebar,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from '@cloudrive/shared/ui'
import { IconArrowLeft, IconSearch } from '@tabler/icons-react'
import { Link, useLocation, useNavigate } from '@tanstack/react-router'
import { useCallback, useRef, useState } from 'react'

import { SETTINGS_MENU } from '@/data/settings-menu'
import { useStorageUsage } from '@/hooks/use-storage-usage'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

const SEARCH_LABEL = 'Search settings'

export default function SettingsSidebar({
  className,
  ...props
}: React.ComponentProps<typeof Sidebar>) {
  const { isMobile, setOpenMobile } = useSidebar()
  const navigate = useNavigate()
  const pathname = useLocation().pathname.replace(/\/$/, '')
  const { workspace, wsId, orgId } = useWorkspaceContext()
  const { isLoading, used, total, hasUsage, knownLimits, accountCount } = useStorageUsage(
    wsId ?? undefined
  )
  const [query, setQuery] = useState('')
  const searchLabel = useRef<HTMLSpanElement>(null)
  const fitPlaceholder = useCallback((input: HTMLInputElement | null) => {
    const label = searchLabel.current
    if (!input || !label) return

    // Font loading and custom text spacing can change the label without resizing the input.
    const observer = new ResizeObserver(() => {
      input.placeholder =
        label.getBoundingClientRect().width <= input.getBoundingClientRect().width
          ? SEARCH_LABEL
          : 'Search'
    })
    observer.observe(label)
    observer.observe(input)
    return () => observer.disconnect()
  }, [])

  const wsBadge = workspace?.name || workspace?.slug
  const percent = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0
  const storageLabel = hasUsage ? `${percent}%` : '—'

  const matches = (label: string) =>
    query ? label.toLowerCase().includes(query.toLowerCase()) : true

  const storageCard = (
    <SidebarFooter className="shrink-0 p-3 pb-4">
      <Link
        to="/storage"
        search={{ ws: wsId || undefined }}
        className="block rounded-xl border border-border bg-background p-3 transition-colors hover:bg-accent/40"
      >
        <div className="flex flex-wrap items-center justify-between wrap-anywhere">
          <span className="text-sm font-extrabold">{wsBadge ?? 'Workspace'} storage</span>
          <span className="text-sm font-extrabold text-primary">
            {isLoading ? '…' : storageLabel}
          </span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{ width: `${percent}%` }}
          />
        </div>
        <p className="mt-2 text-[13px] font-semibold text-muted-foreground">
          {isLoading ? (
            <span className="inline-block h-3 w-2/3 rounded bg-foreground/10" data-slot="skeleton">
              <span className="sr-only">Loading usage…</span>
            </span>
          ) : hasUsage ? (
            `${formatBytes(used)} of ${formatBytes(total)} · ${knownLimits} known limit${knownLimits === 1 ? '' : 's'}`
          ) : accountCount ? (
            'No known limits'
          ) : (
            'Connect an account to see usage'
          )}
        </p>
        <span className="mt-2 inline-flex items-center gap-1 text-[13px] font-bold text-primary">
          Manage storage
          <span aria-hidden="true">→</span>
        </span>
      </Link>
    </SidebarFooter>
  )

  return (
    <Sidebar
      collapsible="none"
      className={cn(
        'min-w-0 flex-1 border-r font-nunito bg-[#f7f9fb] text-[#14243d] [--border:#dfe8f2] [--muted-foreground:#526781] [--primary:#0067bb] dark:bg-[#0f1726] dark:text-foreground dark:[--border:#304158] dark:[--muted-foreground:#afc1db] dark:[--primary:#9addff]',
        className
      )}
      {...props}
    >
      <SidebarHeader className="h-[68px] shrink-0 justify-center border-b border-[#E2E8F0] bg-white px-3 py-0 dark:border-[#243248] dark:bg-[#131B2B]">
        <div className="flex items-center gap-2.5">
          <SidebarMenu className="max-md:w-[44px] w-9 shrink-0">
            <SidebarMenuItem>
              <SidebarMenuButton
                size="lg"
                tooltip="Back to Drive"
                className="max-md:w-[44px] w-9 justify-center rounded-[10px] border border-border bg-background shadow-xs md:h-9 md:p-0"
                onClick={() => {
                  void navigate({ to: '/dashboard' })
                  setOpenMobile(false)
                }}
                aria-label="Back to Drive"
              >
                <IconArrowLeft className="size-4" />
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          <div className="flex min-w-0 flex-1 flex-col leading-tight">
            <span className="truncate text-lg font-black">Settings</span>
            <span className="truncate text-xs text-muted-foreground">Back to Drive</span>
          </div>
          {wsBadge && (
            <span className="max-w-[40%] truncate rounded-lg bg-[#edf3fa] px-2 py-[3px] text-xs font-bold text-muted-foreground dark:bg-muted">
              {wsBadge}
            </span>
          )}
        </div>
      </SidebarHeader>

      <SidebarContent className="gap-0 max-md:[@media(max-height:25rem)]:flex-none max-md:[@media(max-height:25rem)]:overflow-visible">
        <div className="px-3 pt-4 pb-1 max-md:px-[12px]">
          <label className="relative flex h-[38px] items-center gap-2.5 rounded-[10px] border border-border max-md:gap-[8px] bg-background px-[13px] max-md:px-[8px] focus-within:ring-2 focus-within:ring-ring">
            <IconSearch className="size-[15px] shrink-0 text-muted-foreground" />
            <span
              ref={searchLabel}
              aria-hidden="true"
              className="invisible absolute right-0 w-max text-base whitespace-nowrap md:text-sm"
            >
              {SEARCH_LABEL}
            </span>
            <input
              ref={fitPlaceholder}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="min-w-0 flex-1 scroll-my-4 bg-transparent font-semibold text-base md:text-sm outline-none placeholder:text-muted-foreground"
              aria-label={SEARCH_LABEL}
            />
            <kbd className="hidden md:block shrink-0 rounded-md border border-border bg-muted px-1.5 py-px font-geist-mono text-xs font-medium text-muted-foreground">
              ⌘ ,
            </kbd>
          </label>
        </div>

        <div className="flex flex-col gap-0.5 px-3 pb-4">
          {SETTINGS_MENU.map((group) => {
            const items = group.items.filter((item) => matches(item.label))
            if (items.length === 0) return null
            return (
              <SidebarGroup key={group.label} className="gap-1 px-0 py-1.5">
                <div className="flex min-h-7 items-center px-2 wrap-anywhere">
                  <span className="text-[11.5px] font-extrabold tracking-wider text-muted-foreground uppercase">
                    {group.label}
                  </span>
                </div>
                <SidebarGroupContent>
                  <SidebarMenu className="gap-0.5">
                    {items.map((item) => {
                      const Icon = item.icon
                      return (
                        <SidebarMenuItem key={item.to}>
                          <SidebarMenuButton
                            asChild
                            tooltip={item.label}
                            isActive={pathname === item.to}
                            className="min-h-[38px] h-auto gap-3 rounded-[10px] px-3 text-[14.5px] font-semibold text-[#344963] hover:bg-sidebar-accent data-[active=true]:bg-[#e1f0ff] data-[active=true]:font-extrabold data-[active=true]:text-primary dark:text-[#cbd5e1] dark:data-[active=true]:bg-[#163555]"
                          >
                            <Link
                              to={item.to}
                              search={{ org: orgId || undefined, ws: wsId || undefined }}
                            >
                              <Icon className="size-4 shrink-0" />
                              <span className="flex-1 whitespace-normal wrap-anywhere">
                                {item.label}
                              </span>
                            </Link>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      )
                    })}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            )
          })}
        </div>
        {isMobile && storageCard}
      </SidebarContent>

      {!isMobile && storageCard}
      <SidebarRail className="hidden" />
    </Sidebar>
  )
}
