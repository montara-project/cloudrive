import { formatBytes } from '@cloudrive/shared/lib'
import { Button, Checkbox, LoadingRows } from '@cloudrive/shared/ui'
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

import { cleanupQueries } from '@/lib/api/queries/manager-cleanup'

import { itemKey, transferPrefill } from './cleanup-model'
import CleanupReview from './cleanup-review'
import { CleanupRow } from './cleanup-row'
import { count, Failure, More } from './parts'

const labels = {
  trash: 'Move to Trash',
  restore: 'Restore',
  delete: 'Delete permanently',
} satisfies Record<CleanupAction, string>

export default function CleanupList({
  wsId,
  owner,
  category,
  filters,
  transfer,
}: {
  wsId: string
  owner: boolean
  category: CleanupListCategory
  filters: CleanupFilters
  transfer: (prefill: TransferPrefill) => void
}) {
  const query = useInfiniteQuery(cleanupQueries.items(wsId, category, filters))
  const [checked, setChecked] = useState(new Set<string>())
  const [review, setReview] = useState<{ action: CleanupAction; items: CleanupItem[] }>()
  const movable = category === 'large' || category === 'old'
  const items = query.data?.pages.flatMap((page) => page.data) ?? []
  const selectable = items.filter((item) => item.actions.length || (movable && item.key !== null))
  const selected = selectable.filter((item) => checked.has(itemKey(item)))
  const actions = (['trash', 'restore', 'delete'] as const)
    .filter((action) => action !== 'delete' || owner)
    .map((action) => ({ action, items: selected.filter((item) => item.actions.includes(action)) }))
    .filter((entry) => entry.items.length)
  if (query.isPending) return <LoadingRows label="Loading files…" count={5} />
  if (query.isError && !items.length)
    return <Failure error={query.error} retry={() => void query.refetch()} />
  return (
    <div className="space-y-3">
      {query.data?.pages.some((page) => page.metadata.partial) && (
        <p role="alert">These results are incomplete. Scan again to see everything.</p>
      )}
      {!items.length && (
        <p className="text-muted-foreground">
          {query.hasNextPage
            ? 'Nothing found on this page. Load more to keep checking.'
            : 'Nothing found.'}
        </p>
      )}
      {selectable.length > 0 && (
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 bg-background py-2">
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              setChecked(selected.length ? new Set() : new Set(selectable.map(itemKey)))
            }
          >
            {selected.length ? 'Clear selection' : 'Select all loaded'}
          </Button>
          {selected.length > 0 && (
            <>
              <span role="status" className="tabular-nums">
                {count(selected.length, 'item')},{' '}
                {formatBytes(selected.reduce((sum, item) => sum + (item.size ?? 0), 0))}
              </span>
              {movable && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const prefill = transferPrefill(selected)
                    if (typeof prefill === 'string') toast.warning(prefill)
                    else transfer(prefill)
                  }}
                >
                  Move to another account
                </Button>
              )}
              {actions.map(({ action, items: targets }) => (
                <Button
                  key={action}
                  type="button"
                  variant={action === 'delete' ? 'destructive' : 'outline'}
                  onClick={() => setReview({ action, items: targets })}
                >
                  {labels[action]} ({targets.length})
                </Button>
              ))}
            </>
          )}
        </div>
      )}
      {items.length > 0 && (
        <ul className="divide-y rounded-xl border bg-card">
          {items.map((item) => (
            <CleanupRow
              key={itemKey(item)}
              item={item}
              control={
                selectable.includes(item) && (
                  <Checkbox
                    className="mt-0.5"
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
      )}
      {query.isError && <Failure error={query.error} retry={() => void query.fetchNextPage()} />}
      <More query={query} />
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
