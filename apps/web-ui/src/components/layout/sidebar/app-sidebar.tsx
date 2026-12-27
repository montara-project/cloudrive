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

import { SearchButton } from '@/components/layout/global-search'
import { SIDEBAR_MENU } from '@/data/sidebar-menu'

import NavAccounts from './nav-accounts'
import NavFolders from './nav-folders'
import NavMain from './nav-main'
import NavStorageCard from './nav-storage-card'
import OrganizationRail from './organization-rail'
import SettingsSidebar from './settings-sidebar'
import WorkspaceSelect from './workspace-switch'

type AppSidebarProps = React.ComponentProps<typeof Sidebar> & { onSearch: () => void }

/**
 * The redesigned shell: a slim organization rail (logo, org switcher, collapse
 * toggle) beside the main sidebar (workspace switcher, search, main menu,
 * workspace folders, utilities, upgrade card). Both headers are h-16 with a
 * bottom border so they line up with the content top bar (SidebarLayout).
 */
export default function AppSidebar({ onSearch, ...props }: AppSidebarProps) {
  const { isMobile, open, setOpenMobile } = useSidebar()
  const menu = SIDEBAR_MENU
  const pathname = useLocation().pathname
  const drive = pathname.replace(/\/$/, '') === '/drive'
  const inSettings =
    pathname === '/settings' ||
    pathname.startsWith('/settings/') ||
    (pathname === '/preview' &&
      new URLSearchParams(window.location.search).get('content') === 'settings')

  return (
    <Sidebar collapsible="icon" className="overflow-clip" {...props}>
      <div
        className="flex size-full min-h-0 max-md:[&_a]:min-h-11 max-md:[&_button]:min-h-11"
        onClick={(event) => {
          if (isMobile && (event.target as Element).closest('a[href]')) setOpenMobile(false)
        }}
      >
        {/* Organization rail — always icon width, holds the org switcher */}
        <Sidebar
          collapsible="none"
          className="w-14! shrink-0 border-r md:w-(--sidebar-width-icon)!"
        >
          <SidebarHeader
            className={
              drive
                ? 'h-12 justify-center border-b p-1'
                : 'h-16 justify-center border-b px-1 md:px-2'
            }
          >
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
          {!isMobile && <SidebarRail className="right-0! w-2 translate-x-0!" />}
        </Sidebar>

        {/* Main panel swaps to the settings nav on /settings (see
          SettingsSidebar) — the org rail beside it stays. Visible in the
          mobile sheet too; hiding it here would leave phone users a rail
          with no navigation. */}
        {(isMobile || open) &&
          (inSettings ? (
            <SettingsSidebar />
          ) : (
            <Sidebar collapsible="none" className="min-w-0 flex-1">
              <SidebarHeader
                className={
                  drive
                    ? 'h-12 justify-center border-b p-2 [&_button]:h-8'
                    : 'h-16 justify-center border-b px-3'
                }
              >
                <WorkspaceSelect />
              </SidebarHeader>
              <SidebarContent className={drive ? 'gap-0 py-1' : undefined}>
                {!drive && (
                  <div className="px-3 pt-4">
                    <SearchButton
                      onClick={() => {
                        setOpenMobile(false)
                        onSearch()
                      }}
                    />
                  </div>
                )}
                <NavMain compact={drive} title="Main Menu" items={menu.navDrive} />
                <NavAccounts />
                <NavFolders />
                {!drive && menu.navSetting.length > 0 && (
                  <NavMain title="Other" items={menu.navSetting} />
                )}
                {!drive && (
                  <SidebarFooter className="mt-auto p-3 pb-4">
                    <NavStorageCard />
                  </SidebarFooter>
                )}
              </SidebarContent>
              {drive && menu.navSetting.length > 0 && (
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
