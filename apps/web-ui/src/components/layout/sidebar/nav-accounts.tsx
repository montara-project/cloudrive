import { cn, hrefToLocation } from '@cloudrive/shared/lib'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  useSidebar,
} from '@cloudrive/shared/ui'
import { Link, useLocation } from '@tanstack/react-router'
import { Pin, Plus, Search } from 'lucide-react'
import { useQueryState } from 'nuqs'
import { useMemo, useState } from 'react'

import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import { AccountIcon } from '../account-identity'
import { useAccountLinks } from '../use-account-links'
import { useAccountPins } from './use-account-pins'

export default function NavAccounts() {
  const { orgId, wsId, isLoading } = useWorkspaceContext()
  const { data: session } = useSession()
  if (isLoading) {
    return (
      <SidebarGroup className="gap-1 px-3 py-1.5">
        <SidebarMenuSkeleton showIcon />
      </SidebarGroup>
    )
  }
  if (!wsId) return null
  return <PinnedAccounts userId={session?.user.id || ''} org={orgId} ws={wsId} />
}

function PinnedAccounts({ userId, org, ws }: { userId: string; org: string; ws: string }) {
  const { loading, failed, links } = useAccountLinks(ws)
  const { pinned, isPinned, togglePin } = useAccountPins(userId, org, ws)
  const { setOpenMobile } = useSidebar()
  const [accountParam] = useQueryState('account')
  const pathname = useLocation().pathname.replace(/\/$/, '')
  const inDrive = pathname === '/drive'
  const [pickerOpen, setPickerOpen] = useState(false)
  const [query, setQuery] = useState('')

  const pinnedLinks = useMemo(() => {
    const byId = new Map(links.map((item) => [item.id, item]))
    return pinned
      .map((id) => byId.get(id))
      .filter((item): item is (typeof links)[number] => !!item)
  }, [links, pinned])

  const filteredLinks = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return links
    return links.filter((item) =>
      `${item.label} ${item.display_name} ${item.account_email ?? ''} ${item.providerName ?? ''} ${item.slug ?? ''}`
        .toLowerCase()
        .includes(q)
    )
  }, [links, query])

  // Hide the entire section when there are no connected accounts (empty-account state).
  if (!loading && !failed && links.length === 0) return null

  return (
    <SidebarGroup className="gap-1 px-3 py-1.5">
      <div className="flex h-6 items-center justify-between px-3">
        <span className="font-nunito text-[11px] leading-none font-extrabold tracking-[1px] text-[#5B7089] uppercase dark:text-[#8FA3BF]">
          Pinned Accounts
        </span>
        {links.length > 0 && (
          <Popover
            open={pickerOpen}
            onOpenChange={(open) => {
              setPickerOpen(open)
              if (!open) setQuery('')
            }}
          >
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Pin or unpin accounts"
                title="Pin accounts"
                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-[#5B7089] transition-colors hover:bg-[#EBF2FA] hover:text-[#14243C] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-md:size-11 dark:text-[#8FA3BF] dark:hover:bg-[#192438] dark:hover:text-[#EEF2F7]"
              >
                <Plus className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
              </button>
            </PopoverTrigger>
            <PopoverContent
              side="right"
              align="start"
              className="w-72 rounded-[14px] border-[#DEE6F0] p-2 shadow-[0_12px_32px_#10294D24] dark:border-[#243248]"
            >
              <label className="flex h-9 items-center gap-2 rounded-lg border border-[#DEE6F0] bg-[#F5F8FC] px-2.5 focus-within:border-[#0078D4] focus-within:bg-white dark:border-[#243248] dark:bg-[#0D131F]">
                <Search
                  className="size-3.5 shrink-0 text-[#536881] dark:text-[#9FB0C9]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  aria-label="Filter accounts to pin"
                  placeholder="Find account"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="min-w-0 flex-1 bg-transparent font-nunito text-[13px] font-semibold text-[#14243C] outline-none placeholder:text-[#536881] dark:text-[#EEF2F7] dark:placeholder:text-[#9FB0C9]"
                />
              </label>
              <ul className="mt-2 max-h-60 space-y-0.5 overflow-y-auto">
                {filteredLinks.length === 0 ? (
                  <li className="px-2 py-3 text-center font-nunito text-xs font-semibold text-[#536881] dark:text-[#9FB0C9]">
                    No matching accounts
                  </li>
                ) : (
                  filteredLinks.map((item) => {
                    const active = isPinned(item.id)
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => togglePin(item.id)}
                          className="flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[#F0F6FC] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:hover:bg-[#192438]"
                        >
                          <AccountIcon
                            brand={item.brand}
                            slug={item.slug}
                            provider={item.providerName}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-nunito text-[13px] font-bold text-[#14243C] dark:text-[#EEF2F7]">
                              {item.label}
                            </span>
                            <span className="block truncate font-nunito text-[11.5px] font-semibold text-[#536881] dark:text-[#9FB0C9]">
                              {item.account_email || item.providerName || item.slug}
                            </span>
                          </span>
                          <span
                            className={cn(
                              'inline-flex size-6 shrink-0 items-center justify-center rounded-md',
                              active
                                ? 'bg-[#E0EEFE] text-[#006ABF] dark:bg-[#14294A] dark:text-[#7EC0FF]'
                                : 'text-[#5B7089] dark:text-[#8FA3BF]'
                            )}
                          >
                            <Pin className={cn('size-3.5', active && 'fill-current')} />
                          </span>
                        </button>
                      </li>
                    )
                  })
                )}
              </ul>
            </PopoverContent>
          </Popover>
        )}
      </div>

      {loading ? (
        <SidebarMenu className="gap-0.5">
          <SidebarMenuItem>
            <SidebarMenuSkeleton showIcon className="h-[34px]" />
          </SidebarMenuItem>
        </SidebarMenu>
      ) : failed ? (
        <p
          role="alert"
          className="px-3 py-1 font-nunito text-xs font-semibold text-[#BE3A31] dark:text-[#F87171]"
        >
          Could not load accounts
        </p>
      ) : pinnedLinks.length === 0 ? (
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="mx-1 flex min-h-[34px] cursor-pointer items-center gap-2 rounded-[9px] px-2.5 text-left font-nunito text-[13px] font-semibold text-[#536881] transition-colors hover:bg-[#EBF2FA] hover:text-[#14243C] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-md:min-h-[44px] dark:text-[#9FB0C9] dark:hover:bg-[#192438] dark:hover:text-[#EEF2F7]"
        >
          <Pin className="size-3.5 shrink-0" aria-hidden="true" />
          <span>Pin an account</span>
        </button>
      ) : (
        <SidebarMenu className="gap-0.5">
          {pinnedLinks.map((item) => {
            const inactive = item.href === '/storage'
            const active = inDrive && accountParam === item.id
            const params = new URLSearchParams()
            if (org) params.set('org', org)
            if (ws) params.set('ws', ws)
            if (!inactive) params.set('account', item.id)
            const target = inactive ? `/storage?${params}` : `/drive?${params}`

            return (
              <SidebarMenuItem key={item.id}>
                <SidebarMenuButton
                  asChild
                  isActive={active}
                  tooltip={item.label}
                  className="h-[34px]! gap-2.5 rounded-[9px]! px-3! font-nunito text-[13.5px] font-semibold! text-[#344963]! transition-colors hover:bg-[#EBF2FA]! hover:text-[#14243C]! data-active:bg-[#E0EEFE]! data-active:font-extrabold! data-active:text-[#006ABF]! max-md:min-h-[44px]! dark:text-[#CBD5E1]! dark:hover:bg-[#192438]! dark:hover:text-[#EEF2F7]! dark:data-active:bg-[#14294A]! dark:data-active:text-[#7EC0FF]!"
                >
                  <Link
                    {...hrefToLocation(target)}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setOpenMobile(false)}
                  >
                    <AccountIcon brand={item.brand} slug={item.slug} provider={item.providerName} />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )
          })}
        </SidebarMenu>
      )}
    </SidebarGroup>
  )
}
