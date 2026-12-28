import { cn, hrefToLocation } from '@cloudrive/shared/lib'
import { type NavMainItem, type NavScope } from '@cloudrive/shared/types'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@cloudrive/shared/ui'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from '@cloudrive/shared/ui'
import { Link } from '@tanstack/react-router'
import { useLocation } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { useQueryState } from 'nuqs'

import { usePoolAccess } from '@/hooks/use-pool-access'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { categorySources, sourceLabels } from '@/lib/category-sources'

type NavMainProps = {
  compact?: boolean
  title: string
  items: NavMainItem[]
}

/**
 * NavMain renders one sidebar section. Rows are flat by default; an entry with
 * `items` becomes a collapsible parent instead, kept because a nested entry's
 * own URL is not a destination the user can land on.
 */
export default function NavMain({ title, items, compact }: NavMainProps) {
  const { allowed } = usePoolAccess()
  const [account] = useQueryState('account')
  const [source] = useQueryState('source')
  const [accounts] = useQueryState('accounts')
  const [providers] = useQueryState('providers')
  const pathname = useLocation().pathname
  const { orgId, wsId } = useWorkspaceContext()

  /**
   * Keep the active organization/workspace in scoped links so navigating never
   * resets the context the header displays.
   */
  const scopedHref = (url: string, scope?: NavScope, params = new URLSearchParams()) => {
    if ((scope === 'organization' || scope === 'workspace') && orgId) params.set('org', orgId)
    if (scope === 'workspace' && wsId) params.set('ws', wsId)

    const query = params.toString()
    return query ? `${url}?${query}` : url
  }

  const isActive = (url: string) =>
    !(url === '/drive' && account) && (pathname === url || pathname.startsWith(`${url}/`))

  const renderSidebarMenu = (item: NavMainItem) => {
    if (item.url === '/storage-manager' && !allowed) return null
    if (item.items.length === 0) {
      const categories = item.url === '/categories'
      const active = item.isActive || (isActive(item.url) && !(categories && source))
      return (
        <SidebarMenuItem key={item.title}>
          <SidebarMenuButton
            tooltip={item.title}
            asChild
            isActive={active}
            className={
              compact
                ? 'h-8 gap-2.5 rounded-md text-sm max-md:rounded-lg max-md:px-[16px] max-md:gap-[16px] max-md:h-auto max-md:py-1 max-md:text-base max-md:font-medium max-md:[&_svg]:size-5! max-md:data-active:font-semibold! text-sidebar-foreground hover:bg-sidebar-accent data-active:bg-primary/10! data-active:text-primary!'
                : 'h-9! gap-3 rounded-lg! border border-transparent text-sm font-medium! text-muted-foreground! hover:bg-sidebar-accent! hover:text-foreground! data-active:border-sidebar-border! data-active:bg-background! data-active:text-foreground! data-active:shadow-xs!'
            }
          >
            <Link
              {...hrefToLocation(scopedHref(item.url, item.scope))}
              aria-current={active ? 'page' : undefined}
            >
              {item.icon && <item.icon />}
              <span className="max-md:whitespace-normal max-md:wrap-anywhere">{item.title}</span>
            </Link>
          </SidebarMenuButton>
          {categories && (
            <SidebarMenuSub>
              {categorySources.map((key) => {
                const selected = isActive(item.url) && source === key
                const params = new URLSearchParams({ source: key })
                if (isActive(item.url) && accounts) params.set('accounts', accounts)
                if (isActive(item.url) && providers) params.set('providers', providers)
                const url = scopedHref(item.url, item.scope, params)
                return (
                  <SidebarMenuSubItem key={key}>
                    <SidebarMenuSubButton asChild isActive={selected}>
                      <Link {...hrefToLocation(url)} aria-current={selected ? 'page' : undefined}>
                        <span>{sourceLabels[key]}</span>
                      </Link>
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                )
              })}
            </SidebarMenuSub>
          )}
        </SidebarMenuItem>
      )
    }

    const groupActive = item.items.some((sub) => isActive(sub.url))

    return (
      <Collapsible
        key={item.title}
        asChild
        defaultOpen={item.isActive || groupActive}
        className="group/collapsible"
      >
        <SidebarMenuItem>
          <CollapsibleTrigger asChild>
            <SidebarMenuButton
              tooltip={item.title}
              isActive={groupActive}
              className="h-9! gap-3 rounded-lg! border border-transparent text-sm font-medium! text-muted-foreground! hover:bg-sidebar-accent! hover:text-foreground! data-active:border-sidebar-border! data-active:bg-background! data-active:text-foreground! data-active:shadow-xs!"
            >
              {item.icon && <item.icon />}
              <span className="max-md:whitespace-normal max-md:wrap-anywhere">{item.title}</span>
              <ChevronRight className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
            </SidebarMenuButton>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <SidebarMenuSub>
              {item.items.map((subItem) => {
                const subActive = isActive(subItem.url)
                return (
                  <SidebarMenuSubItem key={subItem.title}>
                    <SidebarMenuSubButton
                      asChild
                      isActive={subActive}
                      className="data-active:text-primary! data-active:[&>svg]:text-primary!"
                    >
                      <Link
                        {...hrefToLocation(scopedHref(subItem.url, subItem.scope ?? item.scope))}
                        aria-current={subActive ? 'page' : undefined}
                      >
                        {subItem.icon && <subItem.icon />}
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
    <SidebarGroup className={cn('gap-1 px-3 py-1.5', compact && 'px-2 max-md:py-0')}>
      {!compact && (
        <SidebarGroupLabel className="h-7 px-2 text-xs! font-semibold tracking-wider text-muted-foreground! uppercase">
          {title}
        </SidebarGroupLabel>
      )}
      <SidebarMenu className="gap-0.5">{items.map((item) => renderSidebarMenu(item))}</SidebarMenu>
    </SidebarGroup>
  )
}
