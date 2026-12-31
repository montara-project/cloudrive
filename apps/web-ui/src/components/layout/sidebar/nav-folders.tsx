import { hrefToLocation } from '@cloudrive/shared/lib'
import {
  useSidebar,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
} from '@cloudrive/shared/ui'
import { useQueries } from '@tanstack/react-query'
import { Link, useLocation } from '@tanstack/react-router'
import { Folder, Plus } from 'lucide-react'
import { useQueryState } from 'nuqs'
import { useMemo, useState } from 'react'

import { useDriveActions } from '@/components/block/drive/drive-actions'
import { DriveDestinationPicker, newFolderTask } from '@/components/block/drive/drive-destination'
import { useDriveFilters, writeAccount } from '@/components/block/drive/drive-filters'
import { useGoogleAccounts } from '@/components/block/drive/google-accounts'
import { pinnedIds, sidebarFolders, useStarred } from '@/components/block/drive/starred-store'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { AccountIcon } from '../account-identity'
import { useAccountLinks } from '../use-account-links'

function NewFolder({
  wsId,
  account,
  prefix,
}: {
  wsId: string
  account: string | null
  prefix: string
}) {
  const [choosing, setChoosing] = useState(false)
  const actions = useDriveActions(wsId, prefix)
  const targets = actions.targets.filter(
    (t) => t.kind !== 's3_compatible' && (!account || account === t.id)
  )
  if (!targets.length) return null
  return (
    <>
      <SidebarGroupAction
        disabled={actions.busy}
        title="New folder"
        onClick={() => setChoosing(true)}
        className="top-1.5 right-3 size-6 rounded-md text-[#5B7089] hover:bg-[#EBF2FA] hover:text-[#14243C] max-md:top-0.5 max-md:size-11 max-md:after:hidden dark:text-[#8FA3BF] dark:hover:bg-[#192438] dark:hover:text-[#EEF2F7]"
      >
        <Plus className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
        <span className="sr-only">New folder</span>
      </SidebarGroupAction>
      {choosing && (
        <DriveDestinationPicker
          wsId={wsId}
          targets={targets}
          files={[]}
          initial={account ? { account, prefix } : undefined}
          task={newFolderTask}
          close={() => setChoosing(false)}
          confirm={async (target, path, name) => {
            const key = path + name
            if (await actions.run({ account: target.id, action: 'folder', key })) setChoosing(false)
          }}
        />
      )}
    </>
  )
}

export default function NavFolders() {
  const { orgId, wsId, isLoading } = useWorkspaceContext()
  const { isMobile, setOpenMobile } = useSidebar()
  const { ids } = useStarred(wsId)
  const google = useGoogleAccounts(wsId)
  const { links: accountLinks } = useAccountLinks(wsId)
  const accountById = useMemo(
    () => new Map(accountLinks.map((item) => [item.id, item])),
    [accountLinks]
  )
  const [filters] = useDriveFilters()
  // The sidebar mounts on every route. Never scan hundreds of Google Drives.
  const limited = google.accounts.length > 8
  const selected = google.accounts.find((a) => a.id === filters.account)
  const first = google.accounts.slice(0, 8)
  const visible = selected ? [selected, ...first.filter((a) => a !== selected)] : first
  const pins = useQueries({ queries: visible.map((a) => queries.drive.pinned(wsId, a.id)) })
  const { items, hasMore } = sidebarFolders(
    pinnedIds(
      pins.flatMap((pin) => pin.data?.folders ?? []),
      ids
    )
  )
  const incomplete = google.failed || pins.some((pin) => pin.isError || pin.data?.partial)
  const pathname = useLocation().pathname.replace(/\/$/, '')
  const inDrive = pathname === '/drive'
  const [googlePath] = useQueryState('googlePath')
  const { account, prefix } = filters
  const path = inDrive && prefix ? prefix.split('/').filter(Boolean).join('/') : ''
  const currentPrefix = path ? path + '/' : ''

  if (
    !isMobile &&
    inDrive &&
    !items.length &&
    !limited &&
    !incomplete &&
    !pins.some((pin) => pin.data?.more)
  )
    return null

  return (
    <SidebarGroup className="gap-1 px-3 py-1.5">
      <SidebarGroupLabel className="h-6 px-3 font-nunito text-[11px]! leading-none font-extrabold tracking-[1px] text-[#5B7089]! uppercase dark:text-[#8FA3BF]!">
        Pinned Folders
      </SidebarGroupLabel>
      {wsId && !googlePath && pathname !== '/trash' && (
        <NewFolder
          key={JSON.stringify([wsId, pathname, filters])}
          wsId={wsId}
          account={inDrive ? writeAccount(filters) : null}
          prefix={currentPrefix}
        />
      )}
      <SidebarMenu className="gap-0.5">
        {isLoading || (!items.length && (google.loading || pins.some((pin) => pin.isLoading))) ? (
          Array.from({ length: 2 }, (_, index) => (
            <SidebarMenuItem key={index}>
              <SidebarMenuSkeleton className="h-[38px]" />
            </SidebarMenuItem>
          ))
        ) : items.length === 0 ? (
          <li className="px-3 py-1 font-nunito text-[13px] font-semibold text-[#536881] dark:text-[#9FB0C9]">
            {incomplete
              ? 'Could not load Google folders'
              : limited
                ? 'View all starred items for more accounts'
                : 'Star a folder to pin it here'}
          </li>
        ) : (
          items.map((item) => {
            const active = account === item.account && currentPrefix === item.prefix
            const owner = accountById.get(item.account)
            const search = new URLSearchParams({
              org: orgId,
              ws: wsId,
              account: item.account,
              prefix: item.prefix,
            })
            return (
              <SidebarMenuItem key={item.id}>
                <SidebarMenuButton
                  asChild
                  isActive={active}
                  className="h-[38px]! gap-3 rounded-[9px]! px-3! font-nunito text-[14.5px] font-semibold! text-[#344963]! transition-colors hover:bg-[#EBF2FA]! hover:text-[#14243C]! data-active:bg-[#E0EEFE]! data-active:font-extrabold! data-active:text-[#006ABF]! max-md:min-h-[44px]! dark:text-[#CBD5E1]! dark:hover:bg-[#192438]! dark:hover:text-[#EEF2F7]! dark:data-active:bg-[#14294A]! dark:data-active:text-[#7EC0FF]!"
                >
                  <Link
                    {...hrefToLocation(`/drive?${search}`)}
                    title={item.prefix}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setOpenMobile(false)}
                  >
                    <Folder
                      className="size-[18px] shrink-0 text-[#006ABF] dark:text-[#7EC0FF]"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    {owner && (
                      <AccountIcon
                        brand={owner.brand}
                        slug={owner.slug}
                        provider={owner.providerName}
                      />
                    )}
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )
          })
        )}
        {(limited || hasMore || pins.some((pin) => pin.data?.more)) && (
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              className="px-3 font-nunito text-xs text-[#536881] dark:text-[#9FB0C9]"
            >
              <Link
                {...hrefToLocation(`/starred?${new URLSearchParams({ org: orgId, ws: wsId })}`)}
                onClick={() => setOpenMobile(false)}
              >
                {limited ? 'View all starred items' : 'View all'}
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        )}
      </SidebarMenu>
    </SidebarGroup>
  )
}
