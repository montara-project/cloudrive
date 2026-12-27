import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { Entry703, Scope703 } from '@/lib/api/dtos/access703'

import { accessQueries703 } from '@/lib/api/queries/access703'

export function Move703({
  scope,
  drive,
  current,
  parent,
  move,
}: {
  scope: Scope703
  drive: string
  current: string
  parent: string
  move: (entry: Entry703) => void
}) {
  const [trail, set] = useState<Entry703[]>([])
  const target = trail.at(-1)
  const list = useInfiniteQuery({ ...accessQueries703.list(scope, target?.id), enabled: !!target })
  if (!target)
    return (
      <Button variant="outline" onClick={() => set([{ id: drive, name: 'Shared drive root' }])}>
        Move within drive
      </Button>
    )
  return (
    <div className="space-y-2 border p-2 rounded-md">
      <p>Destination · {trail.map((t) => t.name).join(' / ')}</p>
      {list.isLoading && <BusyLabel>Loading folders…</BusyLabel>}
      {list.isError && <p role="alert">Cannot load destination folders.</p>}
      {list.data?.pages
        .flatMap((p) => p.files ?? [])
        .filter((f) => f.mimeType === 'application/vnd.google-apps.folder' && f.id !== current)
        .map((f) => (
          <button
            className="block underline text-left"
            key={f.id}
            onClick={() => set([...trail, f])}
          >
            {f.name}
          </button>
        ))}
      <div className="flex flex-wrap gap-2">
        {list.hasNextPage && (
          <Button
            variant="outline"
            disabled={list.isFetching}
            onClick={() => void list.fetchNextPage()}
          >
            More folders
          </Button>
        )}
        <Button variant="outline" onClick={() => set(trail.slice(0, -1))}>
          {trail.length > 1 ? 'Back' : 'Cancel'}
        </Button>
        <Button disabled={target.id === parent || !list.isSuccess} onClick={() => move(target)}>
          Move here
        </Button>
      </div>
    </div>
  )
}
