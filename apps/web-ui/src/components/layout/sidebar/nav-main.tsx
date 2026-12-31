import { cn, hrefToLocation } from '@cloudrive/shared/lib'
import { type NavMainItem, type NavScope } from '@cloudrive/shared/types'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@cloudrive/shared/ui'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuAction,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from '@cloudrive/shared/ui'
import { Link, useLocation } from '@tanstack/react-router'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useQueryState } from 'nuqs'

import { usePoolAccess } from '@/hooks/use-pool-access'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { categorySources, sourceLabels } from '@/lib/category-sources'

type NavMainProps = {
  compact?: boolean
  hideHeader?: boolean
  title: string
  items: NavMainItem[]
  badges?: Record<string, string | number | undefined>
}

const rowClass =
  'h-[38px]! gap-3 rounded-[9px]! px-3! font-nunito text-[14.5px] leading-none font-semibold! text-[#344963]! transition-colors hover:bg-[#EBF2FA]! hover:text-[#14243C]! data-active:bg-[#E0EEFE]! data-active:font-extrabold! data-active:text-[#006ABF]! [&_svg]:size-[18px]! [&_svg]:shrink-0 [&_svg]:text-[#536881] data-active:[&_svg]:text-[#006ABF]! max-md:min-h-[44px]! max-md:h-auto! max-md:py-2! max-md:text-[15px] dark:text-[#CBD5E1]! dark:hover:bg-[#192438]! dark:hover:text-[#EEF2F7]! dark:data-active:bg-[#14294A]! dark:data-active:text-[#7EC0FF]! dark:[&_svg]:text-[#9FB0C9] dark:data-active:[&_svg]:text-[#7EC0FF]!'

/**
 * NavMain renders one sidebar section with grouped heading, active blue pill
 * styling, optional numeric badges, and workspace-scoped links.
 */
export default function NavMain({ title, items, compact, hideHeader, badges }: NavMainProps) {
  const { allowed } = usePoolAccess()
  const [account] = useQueryState('account')
  const [source] = useQueryState('source')
  const [accounts] = useQueryState('accounts')
  const [providers] = useQueryState('providers')
  const pathname = useLocation().pathname
  const { orgId, wsId } = useWorkspaceContext()

  const scopedHref = (url: string, scope?: NavScope, params = new URLSearchParams()) => {
    if ((scope === 'organization' || scope === 'workspace') && orgId) params.set('org', orgId)
    if (scope === 'workspace' && wsId) params.set('ws', wsId)

    const query = params.toString()
    return query ? `${url}?${query}` : url
  }

  const isRouteActive = (url: string) =>
    !(url === '/drive' && account) && (pathname === url || pathname.startsWith(`${url}/`))

  const isItemActive = (item: NavMainItem) => {
    if (item.isActive) return true
    const routeMatch = isRouteActive(item.url)
    if (!routeMatch) return false
    if (item.url === '/categories' && source) return false
    return true
  }

  const renderSidebarMenu = (item: NavMainItem) => {
    if (item.url === '/storage-manager' && !allowed) return null
    const badge = badges?.[item.title]

    if (item.items.length === 0) {
      const categories = item.url === '/categories'
      const onCategories = isRouteActive('/categories')
      const active = isItemActive(item)

      return (
        <SidebarMenuItem key={item.title}>
          <SidebarMenuButton
            tooltip={item.title}
            asChild
            isActive={active}
            className={cn(
              rowClass,
              categories &&
                onCategories &&
                source &&
                'bg-transparent! font-extrabold! text-[#006ABF]! [&_svg]:text-[#006ABF]! dark:text-[#7EC0FF]! dark:[&_svg]:text-[#7EC0FF]!'
            )}
          >
            <Link
              {...hrefToLocation(scopedHref(item.url, item.scope))}
              aria-current={active ? 'page' : undefined}
            >
              {item.icon && <item.icon aria-hidden="true" />}
              <span className="min-w-0 flex-1 truncate max-md:whitespace-normal max-md:wrap-anywhere">
                {item.title}
              </span>
              {badge !== undefined && (
                <span className="ml-auto shrink-0 rounded-[7px] bg-[#E3ECF7] px-2 py-0.5 font-nunito text-[12px] leading-none font-extrabold text-[#405773] tabular-nums dark:bg-[#1E2E47] dark:text-[#CBD5E1]">
                  {badge}
                </span>
              )}
            </Link>
          </SidebarMenuButton>
          {categories && onCategories && (
            <Collapsible defaultOpen className="group/sources">
              <CollapsibleTrigger asChild>
                <SidebarMenuAction
                  aria-label="Category sources"
                  className="top-0! right-1! size-[38px]! max-md:size-11! text-[#006ABF] dark:text-[#7EC0FF]"
                >
                  <ChevronDown
                    aria-hidden="true"
                    className="-rotate-90 group-data-[state=open]/sources:rotate-0"
                  />
                </SidebarMenuAction>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <SidebarMenuSub className="mr-0 ml-5 gap-0 border-l-2 border-border py-0 pr-0 pl-2">
                  {categorySources.map((key) => {
                    const selected = onCategories && source === key
                    const params = new URLSearchParams({ source: key })
                    if (accounts) params.set('accounts', accounts)
                    if (providers) params.set('providers', providers)
                    const url = scopedHref(item.url, item.scope, params)
                    return (
                      <SidebarMenuSubItem key={key}>
                        <SidebarMenuSubButton
                          asChild
                          isActive={selected}
                          className="h-[30px] rounded-lg px-3 font-nunito text-[14px] font-semibold text-[#344963] data-active:bg-[#E0EEFE]! data-active:font-extrabold data-active:text-[#006ABF]! max-md:min-h-11 dark:text-[#CBD5E1] dark:data-active:bg-[#14294A]! dark:data-active:text-[#7EC0FF]!"
                        >
                          <Link
                            {...hrefToLocation(url)}
                            aria-current={selected ? 'page' : undefined}
                          >
                            <span>{sourceLabels[key]}</span>
                          </Link>
                        </SidebarMenuSubButton>
                      </SidebarMenuSubItem>
                    )
                  })}
                </SidebarMenuSub>
              </CollapsibleContent>
            </Collapsible>
          )}
        </SidebarMenuItem>
      )
    }

    const groupActive = item.items.some((sub) => isRouteActive(sub.url))

    return (
      <Collapsible
        key={item.title}
        asChild
        defaultOpen={item.isActive || groupActive}
        className="group/collapsible"
      >
        <SidebarMenuItem>
          <CollapsibleTrigger asChild>
            <SidebarMenuButton tooltip={item.title} isActive={groupActive} className={rowClass}>
              {item.icon && <item.icon aria-hidden="true" />}
              <span className="min-w-0 flex-1 truncate max-md:whitespace-normal max-md:wrap-anywhere">
                {item.title}
              </span>
              <ChevronRight
                className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90"
                aria-hidden="true"
              />
            </SidebarMenuButton>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <SidebarMenuSub>
              {item.items.map((subItem) => {
                const subActive = isRouteActive(subItem.url)
                return (
                  <SidebarMenuSubItem key={subItem.title}>
                    <SidebarMenuSubButton
                      asChild
                      isActive={subActive}
                      className="data-active:text-[#006ABF]! data-active:[&>svg]:text-[#006ABF]! dark:data-active:text-[#7EC0FF]!"
                    >
                      <Link
                        {...hrefToLocation(scopedHref(subItem.url, subItem.scope ?? item.scope))}
                        aria-current={subActive ? 'page' : undefined}
                      >
                        {subItem.icon && <subItem.icon aria-hidden="true" />}
                        <span>{subItem.title}</span>
                      </Link>
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                )
              })}
            </SidebarMenuSub>
          </CollapsibleContent>
        </SidebarMenuItem>
      </Collapsible>
    )
  }

  return (
    <SidebarGroup className={cn('gap-1 px-3 py-1.5', compact && 'px-2 py-1')}>
      {!hideHeader && (
        <SidebarGroupLabel className="h-6 px-3 font-nunito text-[11px]! leading-none font-extrabold tracking-[1px] text-[#5B7089]! uppercase dark:text-[#8FA3BF]!">
          {title}
        </SidebarGroupLabel>
      )}
      <SidebarMenu className="gap-0.5">{items.map((item) => renderSidebarMenu(item))}</SidebarMenu>
    </SidebarGroup>
  )
}
