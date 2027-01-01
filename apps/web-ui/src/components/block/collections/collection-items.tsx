import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { formatBytes, hrefToLocation, toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel, Button, LoadingRows } from '@cloudrive/shared/ui'
import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowUp,
  IconChevronDown,
  IconCloud,
  IconFolder,
  IconFolderOpen,
  IconPencil,
  IconRefresh,
  IconSearch,
  IconTags,
  IconTrash,
  IconX,
} from '@tabler/icons-react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'

import { PageEmpty, PageError } from '@/components/block/common/page-status'
import { AccountIdentity } from '@/components/layout/account-identity'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { collectionQueries, useCollectionMutations } from '@/lib/api/queries/collections'

import { plural } from '../dashboard/dashboard-model'
import FileIcon from '../dashboard/file-icon'
import {
  Choice,
  listHeader,
  primaryButton,
  Search,
  SharedEmpty,
  SortMenu,
} from '../drive/shared-controls'
import { isGone, poolOutline } from '../pools/pool-parts'
import {
  type CollectionItemSortField,
  filterCollectionItems,
  formatCollectionDate,
  isValidCollectionDate,
} from './collection-model'
import { itemHref } from './item-href'
import { CollectionNameDialog } from './name-dialog'

const itemColumns =
  'grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-4 @min-[52rem]:grid-cols-[minmax(0,1.9fr)_minmax(0,1.1fr)_5.5rem_7.5rem_5rem]'

export function CollectionItems({
  id,
  wsId,
  canManage,
  back,
}: {
  id: string
  wsId: string
  canManage: boolean
  back: () => void
}) {
  const { orgId } = useWorkspaceContext()
  const query = useInfiniteQuery(collectionQueries.items(wsId, id))
  const list = useQuery(collectionQueries.list(wsId))
  const { remove, removeItem } = useCollectionMutations(wsId)
  const [search, setSearch] = useState('')
  const [account, setAccount] = useState('')
  const [sort, setSort] = useState<CollectionItemSortField>('added')
  const [asc, setAsc] = useState(false)
  const [dialog, setDialog] = useState<'rename' | 'delete'>()
  const [removingId, setRemovingId] = useState<string | null>(null)

  const pages = query.data?.pages ?? []
  const items = pages.flatMap((page) => page.data)
  const total = pages[0]?.metadata.total ?? items.length
  const gone = isGone(query.error)
  const listEntry = list.data?.find((entry) => entry.id === id)
  const collectionName = pages[0]?.metadata.name ?? listEntry?.name ?? 'Collection'
  const currentCollection = listEntry ?? {
    id,
    name: collectionName,
    item_count: total,
    created_at: '',
    updated_at: '',
  }

  const accountOptions = new Map<string, string>([
    ['', 'All accounts'],
    ...items.map((item) => [item.account_id, item.account_name] as const),
  ])
  const selectedAccount = accountOptions.has(account) ? account : ''
  const visible = filterCollectionItems(items, {
    search,
    account: selectedAccount,
    sort,
    asc,
  })
  const Arrow = asc ? IconArrowUp : IconArrowDown

  function changeSort(next: string) {
    const field: CollectionItemSortField = next === 'name' || next === 'size' ? next : 'added'
    if (field === sort) {
      setAsc(!asc)
      return
    }
    setSort(field)
    setAsc(field === 'name')
  }

  return (
    <>
      <header className="flex flex-wrap items-center gap-3">
        <Button
          variant="outline"
          size="icon"
          title="All collections"
          aria-label="All collections"
          className="size-9 shrink-0 rounded-[10px] border-border shadow-none max-md:size-11"
          onClick={back}
        >
          <IconArrowLeft />
        </Button>
        <div className="mr-auto min-w-0 flex-[1_1_240px] space-y-0.5 wrap-anywhere">
          <h1 className="text-[28px] leading-10 font-black tracking-tight max-sm:text-2xl">
            {collectionName}
          </h1>
          {pages[0] && (
            <p className="text-muted-foreground tabular-nums">
              {plural(total, 'item')} · Files stay in their connected accounts.
            </p>
          )}
        </div>
        {!gone && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              className={poolOutline}
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              <IconRefresh className={query.isFetching ? 'motion-safe:animate-spin' : undefined} />
              Refresh
            </Button>
            {canManage && pages[0] && (
              <>
                <Button
                  variant="outline"
                  className={poolOutline}
                  onClick={() => setDialog('rename')}
                >
                  <IconPencil /> Rename
                </Button>
                <Button
                  variant="outline"
                  className={poolOutline}
                  onClick={() => setDialog('delete')}
                >
                  <IconTrash /> Delete
                </Button>
              </>
            )}
          </div>
        )}
      </header>
      {query.isPending ? (
        <div className="rounded-[15px] border">
          <LoadingRows
            count={6}
            label="Loading items…"
            rowClassName="min-h-[50px] border-b px-4 last:border-b-0"
            details
          />
        </div>
      ) : query.isError && !items.length ? (
        <PageError
          message={gone ? 'This collection is not available.' : 'Could not load this collection.'}
          retry={gone ? undefined : () => void query.refetch()}
        />
      ) : !items.length ? (
        <SharedEmpty
          icon={IconTags}
          title="This collection is empty"
          description="Open the menu next to any file or folder in All Files and choose Add to collection. Files stay in their connected accounts."
        >
          <Button asChild className={primaryButton}>
            <Link {...hrefToLocation('/drive?' + new URLSearchParams({ org: orgId, ws: wsId }))}>
              <IconFolderOpen /> Browse All Files
            </Link>
          </Button>
        </SharedEmpty>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <Search
              label="Filter items by name"
              value={search}
              change={setSearch}
              className="flex-[1_1_14rem] max-w-[340px] @max-[40rem]:basis-full @max-[40rem]:max-w-none"
            />
            {accountOptions.size > 2 && (
              <Choice
                label="Accounts"
                icon={IconCloud}
                options={accountOptions}
                value={selectedAccount}
                change={setAccount}
              />
            )}
            <div className="ml-auto max-w-full">
              <SortMenu
                sort={{ field: sort, asc, change: changeSort }}
                options={{ added: 'Date added', name: 'Name', size: 'Size' }}
              />
            </div>
          </div>
          {query.isFetchNextPageError && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-[10px] border border-amber-200 bg-amber-50 px-4 py-2.5 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
            >
              <span>Could not load more items.</span>
              <Button
                variant="outline"
                size="sm"
                className="ml-auto rounded-[10px] border-amber-300 font-bold shadow-none max-md:h-11 dark:border-amber-800"
                disabled={query.isFetching}
                onClick={() => void query.fetchNextPage()}
              >
                Retry
              </Button>
            </div>
          )}
          <div className="rounded-[15px] border">
            <div
              className={`${listHeader} hidden rounded-t-[14px] @min-[52rem]:grid ${itemColumns}`}
            >
              {(
                [
                  ['name', 'Name', ''],
                  ['account', 'Account', ''],
                  ['size', 'Size', 'justify-self-end'],
                  ['added', 'Added', ''],
                ] as const
              ).map(([field, label, align]) =>
                field === 'account' ? (
                  <span key={field}>{label}</span>
                ) : (
                  <button
                    key={field}
                    type="button"
                    onClick={() => changeSort(field)}
                    className={`flex w-fit cursor-pointer items-center gap-1 rounded hover:text-primary focus-visible:ring-2 ${align}`}
                  >
                    {label}
                    {sort === field && (
                      <Arrow
                        className="size-3.5 text-primary"
                        aria-label={asc ? 'Ascending' : 'Descending'}
                      />
                    )}
                  </button>
                )
              )}
              <span className="text-right">Actions</span>
            </div>
            {!visible.length ? (
              <PageEmpty icon={IconSearch} message="No items match your filters." size="section">
                <Button
                  variant="outline"
                  className={poolOutline}
                  onClick={() => {
                    setSearch('')
                    setAccount('')
                  }}
                >
                  Clear filters
                </Button>
              </PageEmpty>
            ) : (
              <ul className="divide-y">
                {visible.map((item) => {
                  const href = itemHref(item, orgId, wsId)
                  const validDate = isValidCollectionDate(item.created_at)
                  const addedLabel = formatCollectionDate(item.created_at)
                  return (
                    <li
                      key={item.id}
                      className={`grid ${itemColumns} min-h-[54px] py-2 hover:bg-primary/5 focus-within:bg-primary/5`}
                    >
                      <Link
                        {...hrefToLocation(href)}
                        className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-lg hover:text-primary focus-visible:ring-2"
                      >
                        {item.is_folder ? (
                          <span className="grid size-[30px] shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                            <IconFolder className="size-[18px]" aria-hidden />
                          </span>
                        ) : (
                          <FileIcon
                            className="size-[30px] shrink-0 rounded-lg [&_svg]:size-[18px]"
                            fileName={item.name}
                            contentType={item.mime_type}
                          />
                        )}
                        <span className="min-w-0">
                          <span
                            className="block truncate text-[14.5px] font-bold"
                            title={item.name}
                          >
                            {item.name}
                          </span>
                          <span className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-muted-foreground tabular-nums @min-[52rem]:hidden">
                            <AccountIdentity name={item.account_name} slug={item.provider_slug} />
                            {item.size_bytes !== null && (
                              <span>{formatBytes(item.size_bytes)}</span>
                            )}
                            {validDate && <span>Added {addedLabel}</span>}
                          </span>
                        </span>
                      </Link>
                      <div className="hidden min-w-0 text-[13.5px] font-semibold text-muted-foreground @min-[52rem]:flex @min-[52rem]:items-center">
                        <AccountIdentity name={item.account_name} slug={item.provider_slug} />
                      </div>
                      <span className="hidden text-right text-[13px] text-muted-foreground tabular-nums @min-[52rem]:block">
                        {item.size_bytes === null ? (
                          <span aria-label="Not applicable">-</span>
                        ) : (
                          formatBytes(item.size_bytes)
                        )}
                      </span>
                      <time
                        dateTime={validDate ? item.created_at : undefined}
                        title={validDate ? new Date(item.created_at).toLocaleString() : undefined}
                        className="hidden text-[13px] text-muted-foreground tabular-nums @min-[52rem]:block"
                      >
                        {addedLabel}
                      </time>
                      <div className="flex items-center justify-end gap-1 text-muted-foreground">
                        <Button asChild variant="ghost" size="icon" className="core-action">
                          <Link
                            {...hrefToLocation(href)}
                            aria-label={`Open location for ${item.name}`}
                            title="Open location"
                          >
                            <IconFolderOpen />
                          </Link>
                        </Button>
                        {canManage && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="core-action hover:text-destructive"
                            aria-label={`Remove ${item.name} from this collection`}
                            title="Remove from collection"
                            disabled={removingId === item.id}
                            onClick={() => {
                              setRemovingId(item.id)
                              removeItem.mutate(
                                { id, item: item.id },
                                {
                                  onSuccess: () => toast.success('Removed from collection'),
                                  onError: toastAxiosError,
                                  onSettled: () => setRemovingId(null),
                                }
                              )
                            }}
                          >
                            <IconX />
                          </Button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
            {(query.hasNextPage || total > items.length) && (
              <div className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-t px-4 py-2 text-[13px] font-semibold text-muted-foreground tabular-nums">
                <span>
                  Showing {visible.length} of {total} {total === 1 ? 'item' : 'items'}
                </span>
                {query.hasNextPage && (
                  <Button
                    variant="outline"
                    className={poolOutline}
                    disabled={query.isFetching}
                    onClick={() => void query.fetchNextPage()}
                  >
                    {query.isFetchingNextPage ? (
                      <BusyLabel>Loading…</BusyLabel>
                    ) : (
                      <>
                        Load more <IconChevronDown />
                      </>
                    )}
                  </Button>
                )}
              </div>
            )}
          </div>
        </>
      )}
      {dialog === 'rename' && (
        <CollectionNameDialog
          wsId={wsId}
          collection={currentCollection}
          close={() => setDialog(undefined)}
        />
      )}
      <SimpleAlertDialog
        open={dialog === 'delete'}
        onOpenChange={(isOpen) => !isOpen && setDialog(undefined)}
        title={`Delete “${collectionName}”?`}
        description="This removes the collection only. Its files stay in their accounts."
        confirmText="Delete collection"
        onConfirm={() => {
          if (remove.isPending) return
          remove.mutate(id, {
            onSuccess: () => {
              toast.success('Collection deleted')
              back()
            },
            onError: toastAxiosError,
          })
        }}
      />
    </>
  )
}
