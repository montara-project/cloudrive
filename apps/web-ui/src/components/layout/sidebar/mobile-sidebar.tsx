import { Sheet, SheetClose, SheetContent, SheetTitle, useSidebar } from '@cloudrive/shared/ui'
import { Link } from '@tanstack/react-router'
import { X } from 'lucide-react'

import { SearchButton } from '@/components/layout/global-search'
import { SIDEBAR_MENU } from '@/data/sidebar-menu'

import MobileAccounts from './mobile-accounts'
import NavFolders from './nav-folders'
import NavMain from './nav-main'
import NavPools from './nav-pools'
import NavStorageCard from './nav-storage-card'
import SettingsSidebar from './settings-sidebar'
import WorkspaceSelect from './workspace-switch'

type Props = { drive: boolean; inSettings: boolean; onSearch: () => void }

export default function MobileSidebar({ drive, inSettings, onSearch }: Props) {
  const { openMobile, setOpenMobile } = useSidebar()
  return (
    <Sheet open={openMobile} onOpenChange={setOpenMobile}>
      <SheetContent
        side="left"
        showCloseButton={false}
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          document.querySelector<HTMLElement>('[data-slot="sidebar-trigger"]')?.focus()
        }}
        onClick={(event) => {
          if ((event.target as Element).closest('a[href]')) setOpenMobile(false)
        }}
        className="@container gap-0 bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] data-[side=left]:w-full data-[side=left]:max-w-[26rem] [&_a]:min-h-[44px] [&_button]:min-h-[44px]"
      >
        <SheetTitle className="sr-only">Sidebar</SheetTitle>
        <header className="flex shrink-0 items-center gap-2 px-2 py-2">
          <Link
            to="/dashboard"
            aria-label="Cloudrive"
            className="flex items-center gap-1 pl-1 text-lg font-bold"
          >
            <img src="/images/cloudrive.png" alt="" className="size-9" />
            <span className="@max-[19rem]:hidden">Cloudrive</span>
          </Link>
          <div className="ml-auto min-w-0 max-w-[42%]">
            <WorkspaceSelect mobile />
          </div>
          <SheetClose
            aria-label="Close sidebar"
            className="grid size-[44px] shrink-0 place-items-center border-l"
          >
            <X className="size-5" />
          </SheetClose>
        </header>
        {inSettings ? (
          <SettingsSidebar className="min-h-0 min-w-0 flex-1 [@media(max-height:25rem)]:overflow-y-auto" />
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {!drive && (
                <div className="px-3">
                  <SearchButton
                    onClick={() => {
                      setOpenMobile(false)
                      onSearch()
                    }}
                  />
                </div>
              )}
              <NavMain compact title="Main Menu" items={SIDEBAR_MENU.navDrive} />
              <NavPools />
              <MobileAccounts drive={drive} />
              <NavFolders />
              {!drive && (
                <div className="p-3">
                  <NavStorageCard />
                </div>
              )}
            </div>
            <footer className="mx-2 shrink-0 border-t">
              <NavMain compact title="Other" items={SIDEBAR_MENU.navSetting} />
            </footer>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
