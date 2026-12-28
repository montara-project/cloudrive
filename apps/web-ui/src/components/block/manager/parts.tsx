import type { ReactNode } from 'react'

import { axiosErrorMessage } from '@cloudrive/shared/lib'
import { BusyLabel, Button } from '@cloudrive/shared/ui'

import { isDenied } from '@/components/block/pools/pool-parts'

export function Failure({ error, retry }: { error: unknown; retry: () => void }) {
  if (isDenied(error)) return <p role="alert">You no longer have access to Storage Manager.</p>
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2">
      <span className="wrap-anywhere">{axiosErrorMessage(error)}</span>
      <Button type="button" variant="outline" onClick={retry}>
        Try again
      </Button>
    </div>
  )
}

export function Section({
  title,
  description,
  actions,
  children,
}: {
  title: string
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-[1_1_20rem]">
          <h2 className="text-lg font-semibold">{title}</h2>
          {description && <p className="text-muted-foreground">{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  )
}

export function More({
  query,
}: {
  query: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown }
}) {
  if (!query.hasNextPage) return null
  return (
    <Button
      type="button"
      variant="outline"
      disabled={query.isFetchingNextPage}
      onClick={() => void query.fetchNextPage()}
    >
      {query.isFetchingNextPage ? <BusyLabel>Loading…</BusyLabel> : 'Load more'}
    </Button>
  )
}

export const when = (value: string | null | undefined) =>
  value
    ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    : '—'

export const day = (value: string | null | undefined) =>
  value ? new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—'

export const count = (value: number, one: string, many = `${one}s`) =>
  `${value.toLocaleString()} ${value === 1 ? one : many}`

export const selectClass =
  'h-10 min-w-0 max-w-full rounded-lg border bg-background px-2 text-base @lg:text-sm'
