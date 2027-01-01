import type { ReactNode } from 'react'

import { axiosErrorMessage } from '@cloudrive/shared/lib'
import { BusyLabel, Button } from '@cloudrive/shared/ui'

import { PageError, type StatusSize } from '@/components/block/common/page-status'
import { isDenied } from '@/components/block/pools/pool-parts'

export function Failure({
  error,
  retry,
  size,
}: {
  error: unknown
  retry: () => void
  /** Set it to center the message in an otherwise empty page or section. */
  size?: StatusSize
}) {
  const denied = isDenied(error)
  const message = denied
    ? 'You no longer have access to Storage Manager.'
    : axiosErrorMessage(error)
  if (size) return <PageError message={message} retry={denied ? undefined : retry} size={size} />
  if (denied) return <p role="alert">{message}</p>
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2">
      <span className="wrap-anywhere">{message}</span>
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
          <h2 className="text-xl font-extrabold text-foreground">{title}</h2>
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
