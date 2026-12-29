import { formatBytes } from '@cloudrive/shared/lib'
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
import {
  IconArrowLeft,
  IconBell,
  IconBucket,
  IconBuildingCommunity,
  IconCloud,
  IconEye,
  IconPalette,
  IconRefresh,
  IconSearch,
  IconSettings,
  IconShield,
  IconStack2,
  IconUser,
} from '@tabler/icons-react'
import { Link, useLocation, useNavigate } from '@tanstack/react-router'
import { CircleHelp } from 'lucide-react'
import { useQueryState } from 'nuqs'
import { useCallback, useRef, useState } from 'react'

import { useStorageUsage } from '@/hooks/use-storage-usage'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

const SEARCH_LABEL = 'Search settings'

type SettingsNav = {
  tab: string
  label: string
  icon: typeof IconUser
  badge?: string
}

const GROUPS: Array<{ label: string; items: SettingsNav[] }> = [
  {
    label: 'ACCOUNT',
    items: [
      { tab: 'profile', label: 'Profile', icon: IconUser },
      { tab: 'security', label: 'Security', icon: IconShield },
      { tab: 'notifications', label: 'Notifications', icon: IconBell },
    ],
  },
  {
    label: 'GENERAL',
    items: [
      { tab: 'general', label: 'General', icon: IconSettings },
      { tab: 'appearance', label: 'Appearance', icon: IconPalette },
    ],
  },
  {
    label: 'STORAGE & WORKSPACE',
    items: [
      { tab: 'storage', label: 'Storage', icon: IconCloud, badge: '' },
      { tab: 'sync', label: 'Sync & Indexing', icon: IconRefresh },
      { tab: 's3', label: 'S3 Gateway', icon: IconBucket },
      { tab: 'organizations', label: 'Organizations', icon: IconBuildingCommunity },
      { tab: 'workspaces', label: 'Workspaces', icon: IconStack2 },
    ],
  },
  {
    label: 'SHARING & OTHER',
    items: [
      { tab: 'sharing', label: 'Sharing & Links', icon: IconEye },
      { tab: 'privacy', label: 'Privacy', icon: IconShield },
      { tab: 'help', label: 'Help & About', icon: CircleHelp as never },
    ],
  },
]

const IMPLEMENTED: Record<string, true> = {
  profile: true,
  security: true,
  notifications: true,
  general: true,
  appearance: true,
  storage: true,
  sync: true,
  s3: true,
  organizations: true,
  workspaces: true,
  sharing: true,
  privacy: true,
  help: true,
}

function useSettingsTab() {
  const [tab] = useQueryState('tab')
  if (tab === 'account') return 'profile'
  return tab ?? 'profile'
}

/**
 * The settings sidebar from `Settings — Profile (Redesign)`: replaces the
 * main sidebar panel whenever the Settings menu is accessed (/settings*),
 * keeping the organization rail. Header: back-to-Drive button, title stack,
 * workspace chip. Nav groups mirror the redesign; panels without a redesign
 * yet (security, notifications, …) still navigate to their `?tab=` — the
 * content shell falls back to Profile until they land, so the rows stay
 * honest about being destinations, not dead buttons today.
 */
export default function SettingsSidebar(props: React.ComponentProps<typeof Sidebar>) {
  const { isMobile, setOpenMobile } = useSidebar()
  const navigate = useNavigate()
  const pathname = useLocation().pathname
  const activeTab = useSettingsTab()
  const { workspace, wsId, orgId } = useWorkspaceContext()
  const { isLoading, used, total, hasUsage } = useStorageUsage(wsId ?? undefined)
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
  const [, setTabParam] = useQueryState('tab')
  const [, setViewParam] = useQueryState('view')
  const [, setAccountParam] = useQueryState('account')

  const wsBadge = workspace
    ? (workspace.slug?.toUpperCase() ?? workspace.name.toUpperCase())
    : undefined
  const percent = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0
  const storageLabel = hasUsage ? formatBytes(used) : '—'

  const goTab = (tab: string) => {
    setViewParam(null)
    void setAccountParam(null)
    void setTabParam(tab === 'profile' ? null : tab)
    if (!IMPLEMENTED[tab]) {
      navigate({ to: '/settings', search: { tab, org: orgId || undefined, ws: wsId || undefined } })
    }
  }

  const matches = (label: string) =>
    query ? label.toLowerCase().includes(query.toLowerCase()) : true

  const storageCard = (
    <SidebarFooter className="shrink-0 p-3 pb-4">
      <Link
        to="/storage"
        search={{ ws: wsId || undefined }}
        className="block rounded-2xl border border-border bg-background p-3.5 shadow-xs transition-colors hover:bg-accent/40"
      >
        <div className="flex flex-wrap items-center justify-between wrap-anywhere">
          <span className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
            {wsBadge ?? 'Workspace'} storage
          </span>
          <span className="text-sm font-semibold text-foreground">
            {isLoading ? '…' : storageLabel}
          </span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{ width: `${percent}%` }}
          />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {isLoading ? (
            <span className="inline-block h-3 w-2/3 rounded bg-foreground/10" data-slot="skeleton">
              <span className="sr-only">Loading usage…</span>
            </span>
          ) : hasUsage ? (
            `${percent}% of ${formatBytes(total)} used`
          ) : (
            'Connect an account to see usage'
          )}
        </p>
        <span className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary">
          Manage storage
          <span aria-hidden="true">→</span>
        </span>
      </Link>
    </SidebarFooter>
  )

  return (
    <Sidebar collapsible="none" className="min-w-0 flex-1" {...props}>
      <SidebarHeader className="h-[68px] shrink-0 justify-center border-b px-4">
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
            <span className="truncate text-base font-semibold text-foreground">Settings</span>
            <span className="truncate text-xs text-muted-foreground">Back to Drive · Esc</span>
          </div>
          {wsBadge && (
            <span className="shrink-0 rounded-lg bg-sidebar-accent px-2 py-[3px] text-xs font-medium text-sidebar-accent-foreground">
              {wsBadge}
            </span>
          )}
        </div>
      </SidebarHeader>

      <SidebarContent className="gap-0 max-md:[@media(max-height:25rem)]:flex-none max-md:[@media(max-height:25rem)]:overflow-visible">
        <div className="px-4 pt-4 pb-1 max-md:px-[12px]">
          <label className="relative flex h-9 items-center gap-2.5 rounded-lg border border-input max-md:gap-[8px] bg-background px-[13px] max-md:px-[8px] shadow-xs focus-within:ring-2 focus-within:ring-ring">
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
              className="min-w-0 flex-1 scroll-my-4 bg-transparent text-base md:text-sm outline-none placeholder:text-muted-foreground"
              aria-label={SEARCH_LABEL}
            />
            <kbd className="hidden md:block shrink-0 rounded-md border border-border bg-muted px-1.5 py-px font-geist-mono text-xs font-medium text-muted-foreground">
              ⌘ ,
            </kbd>
          </label>
        </div>

        <div className="flex flex-col gap-1 px-3 pb-4">
          {GROUPS.map((group) => {
            const items = group.items.filter((item) => matches(item.label))
            if (items.length === 0) return null
            return (
              <SidebarGroup key={group.label} className="gap-1 px-0 py-1.5">
                <div className="flex min-h-7 items-center px-2 wrap-anywhere">
                  <span className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
                    {group.label}
                  </span>
                </div>
                <SidebarGroupContent>
                  <SidebarMenu className="gap-0.5">
                    {items.map((item) => {
                      const active = activeTab === item.tab && pathname.startsWith('/settings')
                      const Icon = item.icon ?? CircleHelp
                      const badge = item.tab === 'storage' ? wsBadge : undefined
                      return (
                        <SidebarMenuItem key={item.tab}>
                          <SidebarMenuButton
                            tooltip={item.label}
                            isActive={active}
                            onClick={() => {
                              goTab(item.tab)
                              setOpenMobile(false)
                            }}
                            className="min-h-9 h-auto gap-3 rounded-xl border border-transparent px-[9px] text-sm font-medium text-muted-foreground hover:bg-sidebar-accent hover:text-foreground data-active:border-border data-active:bg-background data-active:text-foreground data-active:shadow-xs"
                          >
                            <Icon className="size-4 shrink-0" />
                            <span className="flex-1 whitespace-normal wrap-anywhere">
                              {item.label}
                            </span>
                            {badge && (
                              <span className="shrink-0 rounded-full bg-primary px-[7px] py-px text-xs font-semibold text-primary-foreground">
                                {badge}
                              </span>
                            )}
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
