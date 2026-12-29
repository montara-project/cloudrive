import { cn } from '@cloudrive/shared/lib'
import { Avatar, AvatarFallback, AvatarImage } from '@cloudrive/shared/ui'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@cloudrive/shared/ui'
import { Skeleton } from '@cloudrive/shared/ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@cloudrive/shared/ui'
import { Plus } from 'lucide-react'
import { useState } from 'react'

import type { Models } from '@/lib/api/models'

import { AddOrganizationForm } from '@/components/block/organizations/form'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

/**
 * Vertical organization list for the dark navy icon rail — one tile per
 * organization; clicking scopes the whole app to it via the `org` query param.
 */
export default function OrganizationRail() {
  const { organizations, organization, isLoading, selectOrganization } = useWorkspaceContext()
  const { isMobile } = useSidebar()
  const [openAdd, setOpenAdd] = useState(false)

  const renderItem = (org: Models.Organization) => {
    const active = org.id === organization?.id

    return (
      <SidebarMenuItem key={org.id} className="relative flex w-full justify-center">
        {active && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-0 h-[22px] w-[3px] -translate-y-1/2 rounded-r-[3px] bg-[#60AFF1]"
          />
        )}
        <Tooltip open={isMobile ? false : undefined}>
          <TooltipTrigger asChild>
            <SidebarMenuButton
              size="lg"
              aria-label={org.name}
              isActive={active}
              aria-current={active ? 'true' : undefined}
              onClick={() => selectOrganization(org.id)}
              className="size-8! justify-center rounded-[11px]! p-0! hover:bg-transparent! data-active:bg-transparent!"
            >
              <Avatar className="size-8 rounded-[11px]">
                {org.logo && <AvatarImage src={org.logo} alt={org.name} />}
                <AvatarFallback
                  className={cn(
                    'rounded-[11px] border-0 font-nunito text-[14px] leading-none font-extrabold transition-colors',
                    active
                      ? 'bg-[#0078D4] text-white'
                      : 'bg-[#1E3352] text-[#D1E1F7] hover:bg-[#274066]'
                  )}
                >
                  {(org.name[0] ?? 'O').toUpperCase()}
                </AvatarFallback>
              </Avatar>
            </SidebarMenuButton>
          </TooltipTrigger>
          <TooltipContent side="right">{org.name}</TooltipContent>
        </Tooltip>
      </SidebarMenuItem>
    )
  }

  return (
    <>
      <SidebarMenu className="items-center gap-3">
        {isLoading
          ? Array.from({ length: 3 }, (_, i) => (
              <SidebarMenuItem key={i} className="flex justify-center">
                <Skeleton className="size-8 rounded-[11px] bg-[#1E3352]" />
              </SidebarMenuItem>
            ))
          : organizations.map(renderItem)}
        <SidebarMenuItem className="flex justify-center">
          <Tooltip open={isMobile ? false : undefined}>
            <TooltipTrigger asChild>
              <SidebarMenuButton
                size="lg"
                aria-label="Add organization"
                onClick={() => setOpenAdd(true)}
                className="size-8! justify-center rounded-[11px]! border border-[#49617E] bg-transparent! p-0! text-[#D1E1F7]! transition-colors hover:border-[#60AFF1] hover:bg-[#1E3352]! hover:text-white!"
              >
                <Plus className="size-[18px]" strokeWidth={2.2} aria-hidden="true" />
              </SidebarMenuButton>
            </TooltipTrigger>
            <TooltipContent side="right">Add organization</TooltipContent>
          </Tooltip>
        </SidebarMenuItem>
      </SidebarMenu>

      <AddOrganizationForm open={openAdd} onOpenChange={setOpenAdd} />
    </>
  )
}
