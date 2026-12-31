import { Sheet, SheetClose, SheetContent, SheetTitle, useSidebar } from '@cloudrive/shared/ui'
import { Link } from '@tanstack/react-router'
import { X } from 'lucide-react'

import { SearchButton } from '@/components/layout/global-search'
import { NAV_FILES, NAV_STORAGE, SIDEBAR_MENU } from '@/data/sidebar-menu'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import { useAccountLinks } from '../use-account-links'
import MobileAccounts from './mobile-accounts'
import NavFolders from './nav-folders'
import NavMain from './nav-main'
import NavStorageCard from './nav-storage-card'
import SettingsSidebar from './settings-sidebar'
import WorkspaceSelect from './workspace-switch'

type Props = { drive: boolean; inSettings: boolean; onSearch: () => void }

export default function MobileSidebar({ drive, inSettings, onSearch }: Props) {
  const { openMobile, setOpenMobile } = useSidebar()
  const { wsId } = useWorkspaceContext()
  const { loading: accountsLoading, links: accountLinks } = useAccountLinks(wsId)
  const storageBadges =
    wsId && !accountsLoading && accountLinks.length > 0
      ? { Accounts: accountLinks.length }
      : undefined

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
        className="@container gap-0 bg-[#F7F9FC] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] data-[side=left]:w-full data-[side=left]:max-w-[26rem] [&_a]:min-h-[44px] [&_button]:min-h-[44px] dark:bg-[#0F1726]"
      >
        <SheetTitle className="sr-only">Sidebar</SheetTitle>
        <header className="flex h-[68px] shrink-0 items-center gap-2 border-b border-[#E2E8F0] bg-white px-3 dark:border-[#243248] dark:bg-[#131B2B]">
          <Link
            to="/dashboard"
            aria-label="Cloudrive"
            className="flex items-center gap-2 font-nunito text-[20px] font-black tracking-[-0.5px] text-[#14243C] dark:text-[#EEF2F7]"
          >
            <img
              src="/static/images/cloudrive.png"
              width={32}
              height={32}
              alt=""
              className="size-8 rounded-[8px] object-contain"
            />
            <span className="@max-[19rem]:hidden">Cloudrive</span>
          </Link>
          <div className="ml-auto max-w-[44%] min-w-0">
            <WorkspaceSelect mobile />
          </div>
          <SheetClose
            aria-label="Close sidebar"
            className="grid size-[44px] shrink-0 cursor-pointer place-items-center rounded-lg text-[#344963] hover:bg-[#EBF2FA] dark:text-[#CBD5E1] dark:hover:bg-[#192438]"
          >
            <X className="size-5" aria-hidden="true" />
          </SheetClose>
        </header>
        {inSettings ? (
          <SettingsSidebar className="scrollbar-seamless min-h-0 min-w-0 flex-1 [@media(max-height:25rem)]:overflow-y-auto" />
        ) : (
          <>
            <div className="scrollbar-seamless min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain py-3">
              <div className="px-3 pb-1">
                <SearchButton
                  onClick={() => {
                    setOpenMobile(false)
                    onSearch()
                  }}
                />
              </div>
              <NavMain compact title="Files" items={NAV_FILES} />
              <NavMain compact title="Storage" items={NAV_STORAGE} badges={storageBadges} />
              <MobileAccounts drive={drive} />
              <NavFolders />
              {!drive && (
                <div className="p-3">
                  <NavStorageCard />
                </div>
              )}
            </div>
            <footer className="shrink-0 border-t border-[#E2E8F0] bg-white px-2 py-1 dark:border-[#243248] dark:bg-[#131B2B]">
              <NavMain compact hideHeader title="Settings" items={SIDEBAR_MENU.navSetting} />
            </footer>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
