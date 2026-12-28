import { cn, hrefToLocation } from '@cloudrive/shared/lib'
import { BusyLabel, LoadingRows } from '@cloudrive/shared/ui'
import { useSidebar } from '@cloudrive/shared/ui'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Check, ChevronRight, Folder, FolderOpen } from 'lucide-react'
import { useState } from 'react'

import { AccountIdentity } from '@/components/layout/account-identity'
import { queries } from '@/lib/api/queries'
import { childrenQuery701 } from '@/lib/api/queries/files701'

import { AccountSync } from '../indexing-status'

type Branch = {
  org: string
  ws: string
  account: string
  current: string | null
  folderId?: string
  prefix: string
  depth: number
  onVisit?: () => void
}

export default function AccountTree({
  name,
  slug,
  brand,
  provider,
  title,
  action,
  ...branch
}: Branch & {
  name: string
  slug?: string
  brand?: string
  provider?: string
  title?: string
  action?: React.ReactNode
}) {
  const { org, ws, account, current, prefix, depth } = branch
  const { isMobile, setOpenMobile } = useSidebar()
  const active = current === prefix
  const ancestor = !active && current?.startsWith(prefix)
  const [override, setOverride] = useState<{ location: string | null; open: boolean }>()
  const open = override?.location === current ? override.open : !!ancestor
  const search = new URLSearchParams({ org, ws, account })
  if (prefix) search.set('prefix', prefix)
  if (branch.folderId) search.set('folderId', branch.folderId)
  const Icon = open ? FolderOpen : Folder

  return (
    <li>
      <div
        className={cn(
          'flex items-center rounded-md text-sm hover:bg-sidebar-accent',
          isMobile && !depth && 'rounded-lg pl-3 text-base font-medium',
          !depth && ancestor && 'bg-primary/10',
          ancestor && 'font-medium',
          active && 'bg-primary/10 font-semibold text-primary hover:bg-primary/15'
        )}
      >
        <button
          type="button"
          aria-expanded={open}
          aria-label={(open ? 'Collapse ' : 'Expand ') + name}
          className="grid h-8 w-6 shrink-0 place-items-center rounded hover:bg-primary/10 max-md:w-11 max-md:order-last"
          onClick={() => setOverride({ location: current, open: !open })}
        >
          <ChevronRight className={cn('size-3.5', open && 'rotate-90')} />
        </button>
        <Link
          {...hrefToLocation('/drive?' + search)}
          onClick={() => {
            branch.onVisit?.()
            setOpenMobile(false)
          }}
          title={title || prefix || name}
          aria-current={active ? 'page' : undefined}
          className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded pr-1 max-md:gap-3"
        >
          {depth ? (
            <Icon className="size-4 shrink-0 fill-primary/15 text-primary" />
          ) : (
            <AccountIdentity
              smallSuffix={!isMobile}
              brand={brand}
              slug={slug}
              provider={provider}
              name={name}
            />
          )}
          {depth > 0 && <span className="truncate">{name}</span>}
          {isMobile && !depth && current !== null && (
            <Check className="ml-auto size-5 shrink-0 text-primary" />
          )}
        </Link>
        {!depth && <AccountSync org={org} ws={ws} account={account} name={name} />}
        {action}
      </div>
      {open && <ChildrenList {...branch} />}
    </li>
  )
}

function ChildrenList(branch: Branch) {
  const { ws, prefix, account, depth } = branch
  const byPath = useInfiniteQuery({
    ...queries.drive.list(ws, prefix, account),
    enabled: !!ws && !branch.folderId,
  })
  const byId = useInfiniteQuery({
    ...childrenQuery701(ws, account, branch.folderId ?? '', prefix),
    enabled: !!ws && !!branch.folderId,
  })
  const listing = branch.folderId ? byId : byPath
  const pages = listing.data?.pages ?? []
  const failed =
    listing.isError ||
    pages.some(
      (page) =>
        page.metadata.partial ||
        (
          ('failed_accounts' in page.metadata ? page.metadata.failed_accounts : undefined) as
            | { account_id: string }[]
            | undefined
        )?.some((f) => f.account_id === account)
    )
  const folders = new Map<string, { name: string; id?: string }>()
  for (const page of pages) {
    for (const entry of page.data) {
      if (
        entry.account_id === account &&
        entry.type === 'folder' &&
        !entry.read_only &&
        !entry.unlinked &&
        entry.name &&
        !/[\\/]/.test(entry.name) &&
        entry.name !== '.' &&
        entry.name !== '..'
      ) {
        const id = entry.provider_slug === 'google_drive' ? entry.id : undefined
        folders.set(id || entry.name, { name: entry.name, id })
      }
    }
  }
  return (
    <ul className={cn('text-xs', depth < 5 && 'ml-3 border-l border-sidebar-border pl-0.5')}>
      {failed ? (
        <li role="alert" className="pl-4">
          <button
            type="button"
            className="py-2 text-primary hover:underline"
            disabled={listing.isFetching}
            onClick={() => void listing.refetch()}
          >
            Retry folders
          </button>
        </li>
      ) : (
        <>
          {[...folders.values()].map(({ name, id }) => (
            <AccountTree
              key={id || name}
              {...branch}
              name={name}
              folderId={id}
              prefix={prefix + name + '/'}
              depth={depth + 1}
            />
          ))}
          {listing.hasNextPage ? (
            <li>
              <button
                type="button"
                className="py-2 pl-4 text-primary hover:underline"
                disabled={listing.isFetching}
                onClick={() => void listing.fetchNextPage()}
              >
                {listing.isFetchingNextPage ? <BusyLabel>Loading…</BusyLabel> : 'Load more'}
              </button>
            </li>
          ) : (
            folders.size === 0 && (
              <li className="py-1.5 pl-4 text-muted-foreground">
                {listing.isPending ? (
                  <LoadingRows count={2} label="Loading folders…" rowClassName="min-h-8" />
                ) : (
                  <span role="status">No subfolders</span>
                )}
              </li>
            )
          )}
        </>
      )}
    </ul>
  )
}
