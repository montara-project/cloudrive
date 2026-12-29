import {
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
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useSidebar,
} from '@cloudrive/shared/ui'
import { Link, useLocation } from '@tanstack/react-router'
import { Settings } from 'lucide-react'
import React from 'react'

import { NAV_FILES, NAV_STORAGE } from '@/data/sidebar-menu'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import { useAccountLinks } from '../use-account-links'
import MobileSidebar from './mobile-sidebar'
import NavAccounts from './nav-accounts'
import NavFolders from './nav-folders'
import NavMain from './nav-main'
import NavStorageCard from './nav-storage-card'
import OrganizationRail from './organization-rail'
import SettingsSidebar from './settings-sidebar'
import WorkspaceSelect from './workspace-switch'

type AppSidebarProps = React.ComponentProps<typeof Sidebar> & { onSearch: () => void }

export default function AppSidebar({ onSearch, ...props }: AppSidebarProps) {
  const { isMobile, open } = useSidebar()
  const { wsId } = useWorkspaceContext()
  const { loading: accountsLoading, links: accountLinks } = useAccountLinks(wsId)
  const pathname = useLocation().pathname
  const drive = pathname.replace(/\/$/, '') === '/drive'
  const inSettings =
    pathname === '/settings' ||
    pathname.startsWith('/settings/') ||
    (pathname === '/preview' &&
      new URLSearchParams(window.location.search).get('content') === 'settings')

  if (isMobile) return <MobileSidebar drive={drive} inSettings={inSettings} onSearch={onSearch} />

  const storageBadges =
    wsId && !accountsLoading && accountLinks.length > 0
      ? { Accounts: accountLinks.length }
      : undefined

  return (
    <Sidebar collapsible="icon" className="overflow-clip border-r-0" {...props}>
      <div className="flex size-full min-h-0">
        {/* Organization rail: fixed 60px dark navy strip */}
        <Sidebar
          collapsible="none"
          className="w-[60px]! shrink-0 border-r-0 bg-[#12243E] text-[#D1E1F7] md:w-(--sidebar-width-icon)!"
        >
          <SidebarHeader className="h-[68px] shrink-0 items-center justify-center border-b border-[#2A3B54] p-0">
            <SidebarLogo />
          </SidebarHeader>
          <SidebarContent className="bg-transparent py-4">
            <SidebarGroup className="p-0">
              <SidebarGroupContent>
                <OrganizationRail />
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter className="items-center bg-transparent px-0 pb-4">
            <RailSettingsButton active={inSettings} />
          </SidebarFooter>
          <SidebarRail className="right-0! w-2 translate-x-0!" />
        </Sidebar>

        {open &&
          (inSettings ? (
            <SettingsSidebar />
          ) : (
            <Sidebar
              collapsible="none"
              className="min-w-0 flex-1 border-r border-[#E2E8F0] bg-[#F7F9FC] dark:border-[#243248] dark:bg-[#0F1726]"
            >
              <SidebarHeader className="h-[68px] shrink-0 justify-center border-b border-[#E2E8F0] bg-white px-5 py-0 dark:border-[#243248] dark:bg-[#131B2B]">
                <Link
                  to="/dashboard"
                  className="inline-flex items-center font-nunito text-[23px] leading-none font-black tracking-[-0.7px] text-[#14243C] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-[#EEF2F7]"
                >
                  Cloudrive
                </Link>
              </SidebarHeader>
              <SidebarContent className="gap-2 py-4">
                <div className="px-4">
                  <WorkspaceSelect />
                </div>
                <NavMain title="Files" items={NAV_FILES} />
                <NavMain title="Storage" items={NAV_STORAGE} badges={storageBadges} />
                <NavAccounts />
                <NavFolders />
              </SidebarContent>
              <SidebarFooter className="p-3 pt-2">
                <NavStorageCard />
              </SidebarFooter>
            </Sidebar>
          ))}
      </div>
    </Sidebar>
  )
}

function SidebarLogo() {
  return (
    <SidebarMenu className="items-center">
      <SidebarMenuItem>
        <SidebarMenuButton
          size="lg"
          asChild
          className="size-10! justify-center rounded-[11px]! p-0! hover:bg-[#1E3352]!"
        >
          <Link to="/dashboard" aria-label="Cloudrive home">
            <img
              src="/static/images/cloudrive.png"
              width={32}
              height={32}
              className="size-8 rounded-[8px] object-contain"
              alt="Cloudrive"
            />
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

function RailSettingsButton({ active }: { active: boolean }) {
  return (
    <SidebarMenu className="items-center">
      <SidebarMenuItem>
        <Tooltip>
          <TooltipTrigger asChild>
            <SidebarMenuButton
              size="lg"
              asChild
              isActive={active}
              aria-label="Settings"
              className={
                active
                  ? 'size-9! justify-center rounded-[10px]! bg-[#0078D4]! p-0! text-white! hover:bg-[#0069BF]!'
                  : 'size-9! justify-center rounded-[10px]! bg-transparent! p-0! text-[#D1E1F7]! hover:bg-[#1E3352]! hover:text-white!'
              }
            >
              <Link to="/settings" aria-current={active ? 'page' : undefined}>
                <Settings className="size-5" aria-hidden="true" />
              </Link>
            </SidebarMenuButton>
          </TooltipTrigger>
          <TooltipContent side="right">Settings</TooltipContent>
        </Tooltip>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
