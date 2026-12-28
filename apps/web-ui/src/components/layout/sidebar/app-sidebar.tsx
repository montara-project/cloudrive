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
  useSidebar,
} from '@cloudrive/shared/ui'
import { Link, useLocation } from '@tanstack/react-router'
import { PanelLeft } from 'lucide-react'
import React from 'react'

import { SIDEBAR_MENU } from '@/data/sidebar-menu'

import MobileSidebar from './mobile-sidebar'
import NavAccounts from './nav-accounts'
import NavFolders from './nav-folders'
import NavMain from './nav-main'
import NavPools from './nav-pools'
import NavStorageCard from './nav-storage-card'
import OrganizationRail from './organization-rail'
import SettingsSidebar from './settings-sidebar'
import WorkspaceSelect from './workspace-switch'

type AppSidebarProps = React.ComponentProps<typeof Sidebar> & { onSearch: () => void }

export default function AppSidebar({ onSearch, ...props }: AppSidebarProps) {
  const { isMobile, open } = useSidebar()
  const menu = SIDEBAR_MENU
  const pathname = useLocation().pathname
  const drive = pathname.replace(/\/$/, '') === '/drive'
  const inSettings =
    pathname === '/settings' ||
    pathname.startsWith('/settings/') ||
    (pathname === '/preview' &&
      new URLSearchParams(window.location.search).get('content') === 'settings')

  if (isMobile) return <MobileSidebar drive={drive} inSettings={inSettings} onSearch={onSearch} />

  return (
    <Sidebar collapsible="icon" className="overflow-clip" {...props}>
      <div className="flex size-full min-h-0">
        {/* Organization rail — always icon width, holds the org switcher */}
        <Sidebar
          collapsible="none"
          className="w-14! shrink-0 border-r md:w-(--sidebar-width-icon)!"
        >
          <SidebarHeader className="h-12 justify-center border-b p-1">
            <SidebarLogo />
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup className="px-1 md:px-2">
              <SidebarGroupContent>
                <OrganizationRail />
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter className="px-1 md:px-2">
            <RailCollapseButton />
          </SidebarFooter>
          <SidebarRail className="right-0! w-2 translate-x-0!" />
        </Sidebar>

        {open &&
          (inSettings ? (
            <SettingsSidebar />
          ) : (
            <Sidebar collapsible="none" className="min-w-0 flex-1">
              <SidebarHeader className="h-12 justify-center border-b p-2 [&_button]:h-8 pointer-coarse:[&_button]:h-11">
                <WorkspaceSelect />
              </SidebarHeader>
              <SidebarContent className="gap-0 py-1">
                <NavMain compact title="Main Menu" items={menu.navDrive} />
                <NavPools />
                <NavAccounts />
                <NavFolders />
                <div className="mt-auto p-2">
                  <NavStorageCard />
                </div>
              </SidebarContent>
              {menu.navSetting.length > 0 && (
                <SidebarFooter className="border-t p-0">
                  <NavMain compact title="Other" items={menu.navSetting} />
                </SidebarFooter>
              )}
            </Sidebar>
          ))}
      </div>
    </Sidebar>
  )
}

function SidebarLogo() {
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton size="lg" asChild className="justify-center p-0 md:h-8">
          <Link to="/dashboard">
            <img src="/images/cloudrive.png" className="size-8" alt="Cloudrive" />
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

/**
 * Rail footer toggle — collapses the main sidebar panel, leaving the
 * organization rail. The rail edge (SidebarRail) does the same.
 */
function RailCollapseButton() {
  const { toggleSidebar, isMobile, open } = useSidebar()
  const label = isMobile ? 'Close sidebar' : open ? 'Collapse sidebar' : 'Expand sidebar'

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          size="lg"
          onClick={toggleSidebar}
          aria-label={label}
          tooltip={label}
          className="justify-center md:h-8 md:p-0 text-muted-foreground"
        >
          <PanelLeft className="size-4.5" />
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
