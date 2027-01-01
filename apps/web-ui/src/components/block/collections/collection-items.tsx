import { formatBytes, hrefToLocation, toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { IconArrowLeft, IconFolder, IconX } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { PageEmpty, PageError, PageLoading } from '@/components/block/common/page-status'
import { AccountIdentity } from '@/components/layout/account-identity'
import PageHeader, { outlinePill } from '@/components/layout/page-header'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { collectionQueries, useCollectionMutations } from '@/lib/api/queries/collections'

import { plural } from '../dashboard/dashboard-model'
import FileIcon from '../dashboard/file-icon'
import { isGone } from '../pools/pool-parts'
import { itemHref } from './item-href'

export function CollectionItems({
  id,
  canManage,
  back,
}: {
  id: string
  canManage: boolean
  back: () => void
}) {
  const { orgId, wsId } = useWorkspaceContext()
  const query = useInfiniteQuery(collectionQueries.items(wsId, id))
  const { removeItem } = useCollectionMutations(wsId)
  const pages = query.data?.pages ?? []
  const items = pages.flatMap((page) => page.data)
  return (
    <>
      <PageHeader
        title={pages[0]?.metadata.name ?? 'Collection'}
        description={
          pages[0] &&
          `${plural(pages[0].metadata.total, 'item')}. Files stay in their own accounts.`
        }
        actions={
          <Button variant="outline" className={outlinePill} onClick={back}>
            <IconArrowLeft /> All collections
          </Button>
        }
      />
      {query.isPending ? (
        <PageLoading label="Loading items…" />
      ) : query.isError && !items.length ? (
        <PageError
          message={
            isGone(query.error) ? 'This collection is not available.' : 'Could not load this page.'
          }
          retry={isGone(query.error) ? undefined : () => void query.refetch()}
        />
      ) : !items.length ? (
        <PageEmpty
          message="This collection is empty."
          description="Open the menu of a file and choose Add to collection."
        />
      ) : (
        <ul className="divide-y overflow-hidden rounded-2xl border">
          {items.map((item) => (
            <li key={item.id} className="flex min-h-14 items-center gap-3 px-4 py-2">
              <Link
                {...hrefToLocation(itemHref(item, orgId, wsId))}
                className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg hover:text-primary focus-visible:ring-2"
              >
                {item.is_folder ? (
                  <IconFolder className="size-[30px] shrink-0 text-primary" aria-hidden />
                ) : (
                  <FileIcon
                    className="size-[30px] shrink-0"
                    fileName={item.name}
                    contentType={item.mime_type}
                  />
                )}
                <span className="min-w-0">
                  <span className="block truncate font-bold" title={item.name}>
                    {item.name}
                  </span>
                  <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                    <AccountIdentity name={item.account_name} slug={item.provider_slug} />
                  </span>
                </span>
              </Link>
              <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums max-sm:hidden">
                {item.size_bytes === null ? '—' : formatBytes(item.size_bytes)}
              </span>
              {canManage && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="max-md:size-11"
                  aria-label={`Remove ${item.name} from this collection`}
                  title="Remove from collection"
                  disabled={removeItem.isPending}
                  onClick={() =>
                    removeItem.mutate({ id, item: item.id }, { onError: toastAxiosError })
                  }
                >
                  <IconX />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {query.hasNextPage && (
        <Button
          variant="outline"
          className={outlinePill + ' self-center'}
          disabled={query.isFetching}
          onClick={() => void query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? <BusyLabel>Loading…</BusyLabel> : 'Load more'}
        </Button>
      )}
    </>
  )
}
