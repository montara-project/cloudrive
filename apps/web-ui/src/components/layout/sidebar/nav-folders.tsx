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
import { IconFolderFilled, IconPlus } from '@tabler/icons-react'
import { useQueries } from '@tanstack/react-query'
import { Link, useLocation } from '@tanstack/react-router'
import { useQueryState } from 'nuqs'
import { useState } from 'react'

import { createDriveFolder, useDriveActions } from '@/components/block/drive/drive-actions'
import { DriveDestinationPicker } from '@/components/block/drive/drive-destination'
import { useDriveFilters, writeAccount } from '@/components/block/drive/drive-filters'
import { useGoogleAccounts } from '@/components/block/drive/google-accounts'
import { pinnedIds, sidebarFolders, useStarred } from '@/components/block/drive/starred-store'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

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
        onClick={() => (account ? createDriveFolder(actions, targets[0]) : setChoosing(true))}
        className="max-md:top-1.5 max-md:size-11 max-md:after:hidden size-6 rounded-md border border-sidebar-border bg-background text-muted-foreground shadow-xs hover:text-foreground"
      >
        <IconPlus className="size-3.5" />
        <span className="sr-only">New folder</span>
      </SidebarGroupAction>
      {choosing && (
        <DriveDestinationPicker
          wsId={wsId}
          targets={targets}
          files={[]}
          close={() => setChoosing(false)}
          confirm={(target, path) => {
            setChoosing(false)
            createDriveFolder({ ...actions, prefix: path }, target)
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
  const [filters] = useDriveFilters()
  // The sidebar mounts on every route. Never scan hundreds of Google Drives.
  const limited = google.accounts.length > 8
  const selected = google.accounts.find((a) => a.id === filters.account)
  const first = google.accounts.slice(0, 8)
  // Prioritize the selected account even if the first seven fill the folder list.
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
      <SidebarGroupLabel className="h-11 md:h-7 px-2 text-[11px]! font-semibold tracking-wider text-muted-foreground/70! uppercase max-md:text-xs! max-md:text-muted-foreground!">
        {inDrive && !isMobile ? 'Pinned folders' : 'Folders'}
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
          Array.from({ length: 3 }, (_, index) => (
            <SidebarMenuItem key={index}>
              <SidebarMenuSkeleton className="h-9" />
            </SidebarMenuItem>
          ))
        ) : items.length === 0 ? (
          <li className="px-2 py-1 text-xs text-muted-foreground">
            {incomplete
              ? 'Could not load Google folders'
              : limited
                ? 'View all starred items for more accounts'
                : 'Star a folder to pin it here'}
          </li>
        ) : (
          items.map((item) => {
            const active = account === item.account && currentPrefix === item.prefix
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
                  className={
                    inDrive || isMobile
                      ? 'max-md:text-[15px] max-md:gap-3 h-8 gap-2 text-[13px] data-active:bg-primary/10! data-active:text-primary!'
                      : 'h-9! gap-3 rounded-lg! border border-transparent text-[13.5px] font-medium! text-muted-foreground! hover:bg-sidebar-accent! hover:text-foreground! data-active:border-sidebar-border! data-active:bg-background! data-active:text-foreground! data-active:shadow-xs!'
                  }
                >
                  <Link
                    {...hrefToLocation(`/drive?${search}`)}
                    title={item.prefix}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setOpenMobile(false)}
                  >
                    <IconFolderFilled className="size-4.5 shrink-0 fill-amber-400 max-md:size-5! text-amber-500" />
                    <span className="truncate">{item.name}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )
          })
        )}
        {(limited || hasMore || pins.some((pin) => pin.data?.more)) && (
          <SidebarMenuItem>
            <SidebarMenuButton asChild className="text-xs text-muted-foreground">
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
