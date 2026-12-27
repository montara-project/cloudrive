import { ProviderIcon } from '@cloudrive/shared/block'
import { cn, hrefToLocation } from '@cloudrive/shared/lib'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  useSidebar,
} from '@cloudrive/shared/ui'
import { Link, useLocation } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { useQueryState } from 'nuqs'
import { useState } from 'react'

import { useAccountLinks } from '@/components/layout/use-account-links'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import AccountTree from './account-tree'

const OPEN_KEY = 'sidebar:accounts'

export default function NavAccounts() {
  const { orgId, wsId, isLoading } = useWorkspaceContext()
  const { loading, failed, links } = useAccountLinks(wsId)
  const { setOpenMobile } = useSidebar()
  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) !== 'false')
  const [account] = useQueryState('account')
  const [prefix] = useQueryState('prefix')
  const path = prefix?.split('/').filter(Boolean).join('/')
  const inDrive = useLocation().pathname.replace(/\/$/, '') === '/drive'
  const manage = hrefToLocation(`/storage?${new URLSearchParams({ org: orgId, ws: wsId })}`)
  const close = () => setOpenMobile(false)

  return (
    <SidebarGroup className={inDrive ? 'border-t px-2 py-2' : 'px-3 py-1.5'}>
      <Collapsible
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          localStorage.setItem(OPEN_KEY, String(next))
        }}
      >
        <div className="flex items-center justify-between px-2">
          <CollapsibleTrigger className="flex min-h-7 items-center gap-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
            {inDrive ? 'Accounts' : 'Storage Accounts'}
          </CollapsibleTrigger>
          <Link
            {...manage}
            onClick={close}
            className={cn('flex items-center text-xs hover:underline', inDrive && 'text-primary')}
          >
            Manage
          </Link>
        </div>
        <CollapsibleContent>
          <SidebarMenu className="gap-0.5">
            {isLoading || loading ? (
              <SidebarMenuItem>
                <SidebarMenuSkeleton showIcon />
              </SidebarMenuItem>
            ) : failed ? (
              <li role="alert" className="px-2 text-xs">
                Could not load storage accounts.
              </li>
            ) : !links.length ? (
              <SidebarMenuItem>
                <SidebarMenuButton asChild>
                  <Link {...manage} onClick={close}>
                    Connect a storage account
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ) : (
              links
                .filter((link, i) => i < 8 || link.id === account)
                .map((link) => {
                  const location = hrefToLocation(link.href)
                  const inactive = location.to === '/storage'
                  if (inDrive && !inactive && wsId && link.id)
                    return (
                      <AccountTree
                        key={wsId + ':' + link.id}
                        name={link.label}
                        slug={link.slug}
                        org={orgId}
                        ws={wsId}
                        account={link.id}
                        current={account === link.id ? (path ? path + '/' : '') : null}
                        prefix=""
                        depth={0}
                      />
                    )
                  const active = !inactive && inDrive && account === link.id
                  const name = link.label
                  return (
                    <SidebarMenuItem key={link.id}>
                      <SidebarMenuButton
                        asChild
                        isActive={active}
                        className={cn(
                          inDrive ? 'h-8 gap-2 pl-6 text-[13px]' : 'h-9 gap-3 rounded-lg',
                          inactive && 'opacity-60'
                        )}
                      >
                        <Link
                          to={location.to}
                          search={{ org: orgId, ws: wsId, ...location.search }}
                          onClick={close}
                          title={link.account_email || name}
                          aria-current={active ? 'page' : undefined}
                        >
                          <ProviderIcon
                            slug={link.slug}
                            className={
                              inDrive ? 'size-4 shrink-0 rounded' : 'size-5 shrink-0 rounded-md'
                            }
                          />
                          <span className="truncate">{name}</span>
                          {inactive && <span className="ml-auto text-xs">Inactive</span>}
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  )
                })
            )}
            {links.length > 8 && (
              <SidebarMenuItem>
                <SidebarMenuButton asChild>
                  <Link {...manage} onClick={close} className="text-primary">
                    View all {links.length} accounts
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )}
          </SidebarMenu>
        </CollapsibleContent>
      </Collapsible>
    </SidebarGroup>
  )
}
