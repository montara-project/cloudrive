import { formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import { LoadingRows } from '@cloudrive/shared/ui'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useRef } from 'react'

import type {
  ConflictAction,
  TransferItem,
  TransferItemFilter,
  TransferJob,
} from '@/lib/api/dtos/transfer-center'

import { PageEmpty } from '@/components/block/common/page-status'
import {
  isRestoring,
  transferQueries,
  useTransferMutations,
} from '@/lib/api/queries/transfer-center'

import { conflicts, reasonLabel, undoItems } from './model'
import { Choice, Pager, Problem, usePages } from './parts'

const statuses: Record<TransferItem['status'], string> = {
  pending: 'Waiting',
  running: 'Transferring',
  verified: 'Copied, original still in place',
  done: 'Done',
  skipped: 'Skipped',
  failed: 'Failed',
}

function describe(item: TransferItem, reviewing: boolean) {
  if (item.conflict && !item.reason && reviewing) return conflicts[item.conflict]
  const reason = item.message || reasonLabel(item.reason)
  if (reviewing) return reason
  return [statuses[item.status], reason].filter(Boolean).join('. ')
}

export function ItemList({
  wsId,
  job,
  filter,
  empty,
}: {
  wsId: string
  job: TransferJob
  filter: TransferItemFilter
  empty: string
}) {
  const { resolve } = useTransferMutations(wsId)
  const reviewing = job.status === 'review'
  const top = useRef<HTMLDivElement>(null)
  const pages = usePages()
  const list = useQuery({
    ...transferQueries.items(wsId, job.id, filter, job.plan, pages.cursor),
    placeholderData: keepPreviousData,
    refetchInterval: job.status === 'running' || isRestoring(job) ? 5000 : false,
  })
  if (list.isPending) return <LoadingRows label="Loading files…" count={3} className="px-3" />
  const items = list.data?.items ?? []
  return (
    <>
      <div ref={top} />
      {list.data && !items.length && (
        <PageEmpty message={pages.page === 1 ? empty : 'No files on this page.'} size="section" />
      )}
      <ul aria-busy={list.isPlaceholderData} className="divide-y text-sm aria-busy:opacity-60">
        {items.map((item) => (
          <li
            key={item.id}
            data-item={item.path}
            className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2"
          >
            <div className="min-w-0 flex-1 basis-40 wrap-anywhere">
              <p className="font-medium">
                {item.path || item.name}
                {!item.folder && item.size !== null && (
                  <span className="font-normal text-muted-foreground">
                    {' '}
                    · {formatBytes(item.size)}
                  </span>
                )}
              </p>
              <p
                className={
                  item.status === 'failed'
                    ? 'text-xs text-destructive'
                    : 'text-xs text-muted-foreground'
                }
              >
                {describe(item, reviewing)}
              </p>
              {item.undo && (
                <p
                  className={
                    item.undo === 'failed'
                      ? 'text-xs text-destructive'
                      : 'text-xs text-muted-foreground'
                  }
                >
                  {[undoItems[item.undo], item.undo_message || reasonLabel(item.undo_reason ?? '')]
                    .filter(Boolean)
                    .join('. ')}
                </p>
              )}
              {item.action === 'rename' && item.target_name && (
                <p className="text-xs text-muted-foreground">New name: {item.target_name}</p>
              )}
            </div>
            {item.conflict && !item.reason && job.actions.includes('resolve') && (
              <Choice
                label={`What to do with ${item.path || item.name}`}
                value={item.action === 'ask' ? '' : item.action}
                placeholder="Choose"
                disabled={resolve.isPending}
                options={[
                  ...(item.conflict === 'folder' ? [{ value: 'merge', label: 'Merge' }] : []),
                  { value: 'rename', label: 'Keep both' },
                  { value: 'skip', label: 'Skip' },
                ]}
                onChange={(action) =>
                  resolve.mutate(
                    { job, items: [{ id: item.id, action: action as ConflictAction }] },
                    { onError: toastAxiosError }
                  )
                }
              />
            )}
          </li>
        ))}
      </ul>
      {list.isError && <Problem error={list.error} retry={() => void list.refetch()} />}
      <div className="px-3 pb-3 empty:hidden">
        <Pager
          label="File pages"
          top={top}
          pages={pages}
          next={list.data?.next}
          loading={list.isPlaceholderData}
        />
      </div>
    </>
  )
}
