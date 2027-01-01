import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { toastAxiosError } from '@cloudrive/shared/lib'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  LoadingRows,
} from '@cloudrive/shared/ui'
import {
  IconArrowDown,
  IconArrowUp,
  IconDotsVertical,
  IconPencil,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconTags,
  IconTrash,
} from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useQueryState } from 'nuqs'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Collection } from '@/lib/api/models/collection'

import { PageEmpty, PageError } from '@/components/block/common/page-status'
import { useGatewayAccess } from '@/hooks/use-gateway-access'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { collectionQueries, useCollectionMutations } from '@/lib/api/queries/collections'

import { plural } from '../dashboard/dashboard-model'
import { DriveViewToggle } from '../drive/drive-view-toggle'
import { listHeader, primaryButton, Search, SharedEmpty, SortMenu } from '../drive/shared-controls'
import { poolOutline } from '../pools/pool-parts'
import { formatRelTime } from '../settings/s3-parts'
import { CollectionItems } from './collection-items'
import {
  type CollectionSortField,
  filterCollections,
  formatCollectionDate,
  isValidCollectionDate,
  readCollectionView,
  writeCollectionView,
} from './collection-model'
import { CollectionNameDialog } from './name-dialog'

const pageTitle = (
  <h1 className="text-[28px] leading-10 font-black tracking-tight max-sm:text-2xl">Collections</h1>
)
const listColumns =
  'grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 @min-[52rem]:grid-cols-[minmax(0,1.8fr)_minmax(6rem,0.55fr)_minmax(8rem,0.75fr)_2.75rem]'

export default function CollectionsContent() {
  const { orgId, wsId } = useWorkspaceContext()
  const canManage = useGatewayAccess(orgId)
  const [id, setId] = useQueryState('collection', { history: 'push' })
  return (
    <div className="@container flex min-w-0 flex-1 flex-col gap-3.5 font-nunito text-sm text-[#14243c] [--muted-foreground:#465f7c] dark:text-foreground dark:[--muted-foreground:#d1dbea] lg:mx-6 lg:mt-1 lg:-mb-1">
      {!wsId ? (
        <>
          {pageTitle}
          <PageEmpty
            icon={IconTags}
            message="No workspace selected"
            description="Pick a workspace in the sidebar to see its collections."
          />
        </>
      ) : id ? (
        <CollectionItems
          key={id}
          id={id}
          wsId={wsId}
          canManage={canManage}
          back={() => void setId(null)}
        />
      ) : (
        <CollectionList
          key={wsId}
          wsId={wsId}
          canManage={canManage}
          open={(next) => void setId(next)}
        />
      )}
    </div>
  )
}

type Dialog = { kind: 'name'; collection?: Collection } | { kind: 'delete'; collection: Collection }

function CollectionActions({
  collection,
  onRename,
  onDelete,
}: {
  collection: Collection
  onRename: () => void
  onDelete: () => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="core-action justify-self-end"
          aria-label={`Actions for ${collection.name}`}
        >
          <IconDotsVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onRename}>
          <IconPencil className="size-4" /> Rename
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onSelect={onDelete}>
          <IconTrash className="size-4" /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function CollectionList({
  wsId,
  canManage,
  open,
}: {
  wsId: string
  canManage: boolean
  open: (id: string) => void
}) {
  const query = useQuery(collectionQueries.list(wsId))
  const { remove } = useCollectionMutations(wsId)
  const [dialog, setDialog] = useState<Dialog>()
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<CollectionSortField>('updated')
  const [asc, setAsc] = useState(false)
  const [view, setView] = useState(readCollectionView)

  function changeSort(next: string) {
    const field: CollectionSortField = next === 'name' || next === 'items' ? next : 'updated'
    if (field === sort) {
      setAsc(!asc)
      return
    }
    setSort(field)
    setAsc(field === 'name')
  }

  const collections = query.data ?? []
  const rows = filterCollections(collections, search, sort, asc)
  const Arrow = asc ? IconArrowUp : IconArrowDown
  const create = canManage && (
    <Button className={primaryButton} onClick={() => setDialog({ kind: 'name' })}>
      <IconPlus /> New collection
    </Button>
  )

  return (
    <>
      <header className="flex min-h-10 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-[1_1_18rem]">
          {pageTitle}
          <p className="mt-0.5 text-muted-foreground">
            Group files from any connected account without moving or copying them.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {!query.isFetching && query.dataUpdatedAt > 0 && collections.length > 0 && (
            <span className="text-[13px] text-muted-foreground tabular-nums max-sm:hidden">
              Updated {formatRelTime(new Date(query.dataUpdatedAt).toISOString())}
            </span>
          )}
          {(collections.length > 0 || query.isError) && (
            <Button
              variant="outline"
              className={poolOutline}
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              <IconRefresh className={query.isFetching ? 'motion-safe:animate-spin' : undefined} />
              Refresh
            </Button>
          )}
          {collections.length > 0 && create}
        </div>
      </header>
      {query.isPending ? (
        <div className="rounded-[15px] border">
          <LoadingRows
            count={5}
            label="Loading collections…"
            rowClassName="min-h-[60px] border-b px-4 last:border-b-0"
            details
          />
        </div>
      ) : query.isError ? (
        <PageError message="Could not load collections." retry={() => void query.refetch()} />
      ) : !collections.length ? (
        <SharedEmpty
          icon={IconTags}
          title="No collections yet"
          description="Group files from any connected account in one place without moving them. Create a collection, then choose Add to collection from any file menu."
        >
          {create}
        </SharedEmpty>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <Search
              label="Search collections"
              value={search}
              change={setSearch}
              className="flex-[1_1_14rem] max-w-[340px] @max-[40rem]:basis-full @max-[40rem]:max-w-none"
            />
            <div className="ml-auto flex max-w-full flex-wrap items-center gap-2.5 @max-[32rem]:w-full @max-[32rem]:justify-between">
              <SortMenu
                sort={{ field: sort, asc, change: changeSort }}
                options={{ updated: 'Last updated', name: 'Name', items: 'Most items' }}
              />
              <DriveViewToggle
                view={view}
                setView={(next) => {
                  const mode = next === 'grid' ? 'grid' : 'list'
                  setView(mode)
                  writeCollectionView(mode)
                }}
              />
            </div>
          </div>
          {!rows.length ? (
            <div className="rounded-[15px] border">
              <PageEmpty
                icon={IconSearch}
                message="No collections match your search."
                description="Try another name or clear the search filter."
                size="section"
              >
                <Button variant="outline" className={poolOutline} onClick={() => setSearch('')}>
                  Clear search
                </Button>
              </PageEmpty>
            </div>
          ) : view === 'list' ? (
            <div className="rounded-[15px] border">
              <div
                className={`${listHeader} hidden rounded-t-[14px] @min-[52rem]:grid ${listColumns}`}
              >
                {(
                  [
                    ['name', 'Collection'],
                    ['items', 'Items'],
                    ['updated', 'Updated'],
                  ] as const
                ).map(([field, label]) => (
                  <button
                    key={field}
                    type="button"
                    onClick={() => changeSort(field)}
                    className="flex w-fit cursor-pointer items-center gap-1 rounded hover:text-primary focus-visible:ring-2"
                  >
                    {label}
                    {sort === field && (
                      <Arrow
                        className="size-3.5 text-primary"
                        aria-label={asc ? 'Ascending' : 'Descending'}
                      />
                    )}
                  </button>
                ))}
                <span className="sr-only">Actions</span>
              </div>
              <ul className="divide-y">
                {rows.map((collection) => {
                  const validDate = isValidCollectionDate(collection.updated_at)
                  const updatedLabel = formatCollectionDate(collection.updated_at)
                  return (
                    <li
                      key={collection.id}
                      className={`grid ${listColumns} min-h-[60px] py-2 last:rounded-b-[14px] hover:bg-primary/5 focus-within:bg-primary/5`}
                    >
                      <button
                        type="button"
                        onClick={() => open(collection.id)}
                        className="flex min-h-11 min-w-0 cursor-pointer items-center gap-3 rounded-lg text-left hover:text-primary focus-visible:ring-2"
                      >
                        <span className="grid size-[38px] shrink-0 place-items-center rounded-[10px] bg-primary/10 text-primary">
                          <IconTags className="size-[20px]" aria-hidden />
                        </span>
                        <span className="min-w-0">
                          <span
                            className="block truncate text-[15px] font-extrabold"
                            title={collection.name}
                          >
                            {collection.name}
                          </span>
                          <span className="block text-[13px] text-muted-foreground tabular-nums @min-[52rem]:hidden">
                            {plural(collection.item_count, 'item')}
                            {validDate ? ` · Updated ${updatedLabel}` : ''}
                          </span>
                        </span>
                      </button>
                      <span className="text-[13px] font-bold text-muted-foreground tabular-nums @max-[52rem]:hidden">
                        {plural(collection.item_count, 'item')}
                      </span>
                      <time
                        dateTime={validDate ? collection.updated_at : undefined}
                        title={
                          validDate ? new Date(collection.updated_at).toLocaleString() : undefined
                        }
                        className="text-[13px] text-muted-foreground tabular-nums @max-[52rem]:hidden"
                      >
                        {updatedLabel}
                      </time>
                      {canManage ? (
                        <CollectionActions
                          collection={collection}
                          onRename={() => setDialog({ kind: 'name', collection })}
                          onDelete={() => setDialog({ kind: 'delete', collection })}
                        />
                      ) : (
                        <span />
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          ) : (
            <ul className="grid gap-3.5 @min-[34rem]:grid-cols-2 @min-[58rem]:grid-cols-3">
              {rows.map((collection) => {
                const validDate = isValidCollectionDate(collection.updated_at)
                const updatedLabel = formatCollectionDate(collection.updated_at)
                return (
                  <li
                    key={collection.id}
                    className="flex min-h-[82px] items-center gap-2 rounded-[15px] border bg-card/40 px-3.5 py-2.5 transition-colors hover:bg-primary/5 focus-within:bg-primary/5"
                  >
                    <button
                      type="button"
                      onClick={() => open(collection.id)}
                      className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg text-left hover:text-primary focus-visible:ring-2"
                    >
                      <span className="grid size-[40px] shrink-0 place-items-center rounded-[10px] bg-primary/10 text-primary">
                        <IconTags className="size-5" aria-hidden />
                      </span>
                      <span className="min-w-0">
                        <span
                          className="block truncate text-[15px] font-extrabold"
                          title={collection.name}
                        >
                          {collection.name}
                        </span>
                        <span className="block text-[13px] text-muted-foreground tabular-nums">
                          {plural(collection.item_count, 'item')}
                          {validDate ? ` · ${updatedLabel}` : ''}
                        </span>
                      </span>
                    </button>
                    {canManage && (
                      <CollectionActions
                        collection={collection}
                        onRename={() => setDialog({ kind: 'name', collection })}
                        onDelete={() => setDialog({ kind: 'delete', collection })}
                      />
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
      {dialog?.kind === 'name' && (
        <CollectionNameDialog
          wsId={wsId}
          collection={dialog.collection}
          close={() => setDialog(undefined)}
        />
      )}
      <SimpleAlertDialog
        open={dialog?.kind === 'delete'}
        onOpenChange={(isOpen) => !isOpen && setDialog(undefined)}
        title={`Delete “${dialog?.collection?.name ?? ''}”?`}
        description="This removes the collection only. Its files stay in their accounts."
        confirmText="Delete collection"
        onConfirm={() => {
          if (remove.isPending || dialog?.kind !== 'delete') return
          remove.mutate(dialog.collection.id, {
            onSuccess: () => {
              toast.success('Collection deleted')
              setDialog(undefined)
            },
            onError: toastAxiosError,
          })
        }}
      />
    </>
  )
}
