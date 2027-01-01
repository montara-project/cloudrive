import { formatBytes } from '@cloudrive/shared/lib'
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@cloudrive/shared/ui'
import { IconDotsVertical } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'

import type { FolderContents } from '@/lib/api/dtos/manager-cleanup'
import type { Pool } from '@/lib/api/models/pools'

import { cleanupQueries } from '@/lib/api/queries/manager-cleanup'

import CleanupReview from '../manager/cleanup-review'
import { contentFilters, matchesContents } from './pool-model'

export function usePoolContents(wsId: string, pools: Pool[]) {
  const query = useQuery({ ...cleanupQueries.pools(wsId), enabled: !!pools.length })
  const [filter, setFilter] = useState<(typeof contentFilters)[number]>('All')
  const [review, setReview] = useState<{
    action: 'hide' | 'trash'
    pool: Pool
    value: FolderContents
  }>()
  const contents = (pool: Pool) => (query.isError ? null : query.data?.[pool.id])
  const matches = (pool: Pool) => matchesContents(contents(pool), filter)
  const controls = (
    <div>
      <div role="group" aria-label="Folder contents" className="flex flex-wrap gap-1">
        {contentFilters.map((label) => (
          <Button
            key={label}
            variant="ghost"
            size="sm"
            aria-pressed={filter === label}
            disabled={label !== 'All' && query.isPending}
            className="px-2 text-xs aria-pressed:bg-primary/10 aria-pressed:text-primary max-md:h-11"
            onClick={() => setFilter(label)}
          >
            {label}
          </Button>
        ))}
      </div>
      {(query.isError || (query.data && pools.some((p) => !contents(p)))) && (
        <Button size="sm" variant="ghost" onClick={() => void query.refetch()}>
          Retry missing counts
        </Button>
      )}
    </div>
  )
  const label = (pool: Pool) => {
    const value = contents(pool)
    if (!value) return query.isFetching ? 'Counting…' : 'Count unavailable'
    if (matchesContents(value, 'Empty'))
      return (
        <Badge variant="secondary" appearance="light">
          Empty
        </Badge>
      )
    return (
      <span
        title="Direct files and folders only"
        className="text-xs tabular-nums text-muted-foreground"
      >
        {' '}
        {value.files} {value.files === 1 ? 'file' : 'files'} · {formatBytes(value.bytes)}
        {value.unknown_sizes > 0 ? ' + unknown sizes' : ''}
        {value.folders > 0 &&
          ' · ' + value.folders + (value.folders === 1 ? ' folder' : ' folders')}
      </span>
    )
  }
  const menu = (pool: Pool, navigation?: ReactNode, name = pool.name) => {
    const value = contents(pool)
    const empty = value && matchesContents(value, 'Empty')
    if (!navigation && !empty) return null
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            variant="ghost"
            aria-label={'Actions for ' + name}
            className="shrink-0 px-1.5 max-md:size-11"
          >
            <IconDotsVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {navigation}
          {empty && (
            <>
              {navigation && <DropdownMenuSeparator />}
              <DropdownMenuItem onSelect={() => setReview({ action: 'hide', pool, value })}>
                Hide from Cloudrive
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                disabled={!value.can_trash}
                onSelect={() => setReview({ action: 'trash', pool, value })}
              >
                Move folder to Trash
              </DropdownMenuItem>
              {!value.can_trash && (
                <p className="px-2 py-1 text-xs text-muted-foreground">
                  Requires an owner with Trash permission.
                </p>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }
  const owner = review?.pool.members.find((m) => m.role === 'owner')
  const dialog = review && (
    <CleanupReview
      wsId={wsId}
      category="empty"
      action={review.action}
      close={() => setReview(undefined)}
      targets={[
        {
          item: {
            pool_id: review.pool.id,
            pool_name: review.pool.name,
            file_id: review.pool.folder_id,
            account_id: review.pool.owner_account_id,
            account_name: owner?.email || owner?.display_name || 'Google Drive',
            name: review.value.name,
            version: review.value.version,
            kind: 'folder',
            key: null,
            shared: true,
            public_link: false,
            in_pool: true,
            size: 0,
          },
        },
      ]}
    />
  )
  return { matches, controls, label, menu, dialog }
}
