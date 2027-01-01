import { formatBytes } from '@cloudrive/shared/lib'
import { Button, Checkbox, LoadingRows } from '@cloudrive/shared/ui'
import { IconCircleCheck, IconArrowsExchange, IconTrash } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import type {
  CleanupAction,
  CleanupFilters,
  CleanupItem,
  CleanupListCategory,
} from '@/lib/api/dtos/manager-cleanup'
import type { TransferPrefill } from '@/lib/api/dtos/transfer-center'

import { PageEmpty } from '@/components/block/common/page-status'
import { cleanupQueries } from '@/lib/api/queries/manager-cleanup'

import { DrivePagination } from '../drive/drive-pagination'
import { itemKey, transferPrefill } from './cleanup-model'
import CleanupReview from './cleanup-review'
import { cleanupGrid, CleanupRow } from './cleanup-row'
import { Failure, More } from './parts'

const labels = {
  hide: 'Hide from Cloudrive',
  trash: 'Move to Trash',
  restore: 'Restore',
  delete: 'Delete permanently',
} satisfies Record<CleanupAction, string>

export default function CleanupList({
  wsId,
  total,
  owner,
  category,
  filters,
  transfer,
}: {
  wsId: string
  total: number
  owner: boolean
  category: CleanupListCategory
  filters: CleanupFilters
  transfer: (prefill: TransferPrefill) => void
}) {
  const query = useInfiniteQuery(cleanupQueries.items(wsId, category, filters))
  const [checked, setChecked] = useState(new Set<string>())
  const [review, setReview] = useState<{ action: CleanupAction; items: CleanupItem[] }>()
  const [page, setPage] = useState(0)
  const movable = category === 'large' || category === 'old'
  const items = query.data?.pages.flatMap((page) => page.data) ?? []
  const current = Math.min(page, Math.max(0, Math.ceil(items.length / 8) - 1))
  const start = current * 8
  const shown = items.slice(start, start + 8)
  const selectable = items.filter((item) => item.actions.length || (movable && item.key !== null))
  const selectableItems = new Set(selectable)
  const available = shown.filter((i) => selectableItems.has(i))
  const marked = available.filter((i) => checked.has(itemKey(i))).length
  const selected = selectable.filter((item) => checked.has(itemKey(item)))
  const actions = (['hide', 'trash', 'restore', 'delete'] as const)
    .filter((action) => action !== 'delete' || owner)
    .map((action) => ({ action, items: selected.filter((item) => item.actions.includes(action)) }))
    .filter((entry) => entry.items.length || (category === 'empty' && entry.action === 'trash'))
  if (query.isPending) return <LoadingRows label="Loading files…" count={5} />
  if (query.isError && !items.length)
    return <Failure error={query.error} retry={() => void query.refetch()} size="section" />
  return (
    <div className="space-y-3">
      {query.data?.pages.some((page) => page.metadata.partial) && (
        <p role="alert">These results are incomplete. Scan again to see everything.</p>
      )}
      {!items.length && (
        <PageEmpty
          message={
            query.hasNextPage
              ? 'Nothing found on this page. Load more to keep checking.'
              : 'Nothing found.'
          }
          size="section"
        />
      )}
      {items.length > 0 && (
        <div className="@container overflow-hidden rounded-2xl border">
          <div className={cleanupGrid + ' min-h-10 bg-muted/50 text-[13px] text-muted-foreground'}>
            <Checkbox
              aria-label="Select this page"
              className="size-4 rounded"
              disabled={!available.length}
              checked={marked === 0 ? false : marked === available.length ? true : 'indeterminate'}
              onCheckedChange={(v) => {
                const next = new Set(checked)
                for (const i of available) {
                  if (v) next.add(itemKey(i))
                  else next.delete(itemKey(i))
                }
                setChecked(next)
              }}
            />
            <span>File name</span>
            <span className="@max-2xl:hidden">Account</span>
            <span className="@max-2xl:hidden">Last modified</span>
            <span>Size {category === 'large' && '↓'}</span>
          </div>
          <ul>
            {shown.map((item) => (
              <CleanupRow
                selected={checked.has(itemKey(item))}
                key={itemKey(item)}
                item={item}
                control={
                  selectableItems.has(item) && (
                    <Checkbox
                      className="size-4 rounded"
                      aria-label={`Select ${item.name}`}
                      checked={checked.has(itemKey(item))}
                      onCheckedChange={() => {
                        const next = new Set(checked)
                        if (!next.delete(itemKey(item))) next.add(itemKey(item))
                        setChecked(next)
                      }}
                    />
                  )
                }
              />
            ))}
          </ul>
          <DrivePagination
            page={current}
            start={start}
            end={start + shown.length}
            count={items.length}
            total={query.hasNextPage ? Math.max(total, items.length) : items.length}
            label={category === 'empty' ? 'folders' : 'files'}
            pageSize={8}
            account=""
            go={setPage}
            searching={false}
            loading={query.isFetchingNextPage}
            busy={query.isFetching}
            loadMore={
              query.hasNextPage && start + 8 >= items.length
                ? async () => !(await query.fetchNextPage()).isError
                : undefined
            }
          />
        </div>
      )}
      {selected.length > 0 && (
        <div className="sticky bottom-2 z-10 flex flex-wrap items-center gap-3 rounded-xl bg-blue-50 p-3 dark:bg-blue-950 [&_button]:rounded-full [&_button]:border-border [&_button]:shadow-none">
          <Button
            type="button"
            variant="ghost"
            className="text-primary mr-auto order-1"
            onClick={() => setChecked(new Set())}
          >
            Clear selection
          </Button>

          <span role="status" className="tabular-nums font-extrabold">
            <IconCircleCheck size={18} className="inline text-primary" /> {selected.length} selected
            · {formatBytes(selected.reduce((sum, item) => sum + (item.size ?? 0), 0))}
          </span>
          {movable && (
            <Button
              type="button"
              variant="outline"
              className="order-2 text-primary"
              onClick={() => {
                const prefill = transferPrefill(selected)
                if (typeof prefill === 'string') toast.warning(prefill)
                else transfer(prefill)
              }}
            >
              <IconArrowsExchange />
              Move to another account
            </Button>
          )}
          {actions.map(({ action, items: targets }) => (
            <Button
              key={action}
              disabled={!targets.length}
              className={'order-3 ' + (action === 'trash' ? 'text-destructive' : '')}
              type="button"
              variant={action === 'delete' ? 'destructive' : 'outline'}
              onClick={() => setReview({ action, items: targets })}
            >
              {action === 'trash' && <IconTrash />}
              {category === 'empty' && action === 'trash'
                ? 'Move to Google Drive Trash'
                : labels[action]}
              {!!targets.length &&
                targets.length !== selected.length &&
                ' (' + targets.length + ')'}
            </Button>
          ))}
        </div>
      )}
      {query.isError && <Failure error={query.error} retry={() => void query.fetchNextPage()} />}
      {!items.length && <More query={query} />}
      {!owner && category === 'trash' && (
        <p className="text-muted-foreground">
          Only the organization owner can delete files permanently.
        </p>
      )}
      {review && (
        <CleanupReview
          wsId={wsId}
          action={review.action}
          category={category}
          targets={review.items.map((item) => ({ item }))}
          close={() => setReview(undefined)}
          finished={() => setChecked(new Set())}
        />
      )}
    </div>
  )
}
