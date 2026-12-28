import { Button, Popover, PopoverContent, PopoverTrigger } from '@cloudrive/shared/ui'
import { IconRefresh } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { createContext, useState } from 'react'

import type { CategoryPage } from '@/lib/api/services/types/s3'

import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { services } from '@/lib/api/services'
import { originLabel } from '@/lib/category-sources'

import { AccountIdentity } from './account-identity'
import { accountLabels } from './account-labels'
import { accountName } from './account-name'

export const IndexingSlot = createContext<HTMLDivElement | null>(null)
const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' })

export function WorkspaceIndexing() {
  const { wsId } = useWorkspaceContext()
  return wsId ? <IndexingStatus key={wsId} workspace={wsId} /> : null
}

export function IndexingStatus({
  workspace,
  progress,
  label,
  brand,
  filtered,
}: {
  workspace?: string
  progress?: CategoryPage['metadata']
  label?: (id: string) => string | undefined
  brand?: (id: string) => string | undefined
  filtered?: boolean
}) {
  const [open, setOpen] = useState(false)
  // Categories already receives live events. Elsewhere fetch only while inspecting status.
  const query = useQuery({
    queryKey: ['indexing-status', workspace],
    enabled: !!workspace && open,
    queryFn: async ({ signal }) =>
      (await services.s3.drive.categoryStatus(workspace!, {}, signal)).data,
    retry: false,
    gcTime: 0,
    refetchInterval: (q) => (open && q.state.data?.indexing ? 10000 : false),
  })
  const meta = workspace
    ? query.isError || (query.isFetching && !query.data)
      ? undefined
      : query.data
    : progress
  const sources = meta?.sources ?? []
  const accounts = useQuery({
    ...queries.storageAccounts.all(workspace ?? ''),
    enabled: !!workspace && open && sources.length > 0,
  })
  const names = accountLabels(accounts.data?.data ?? [])
  const hasFailure = sources.some((s) => s.failure) || !!meta?.failed_accounts?.length
  const pending = meta?.indexing_accounts ?? []
  const failed = meta?.failed_accounts ?? []
  const title = 'Indexing status'
  const summary =
    meta?.total_accounts == null
      ? ''
      : `${meta.indexed_accounts ?? 0} of ${meta.total_accounts} accounts indexed`
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={title}
          title={summary || title}
        >
          <IconRefresh
            className={
              meta?.indexing
                ? 'size-4.5 text-primary motion-safe:animate-[spin_3s_linear_infinite]'
                : 'size-4.5'
            }
          />
          {(pending.length > 0 || hasFailure) && (
            <span
              aria-hidden
              className="absolute top-0 right-0 rounded-full bg-primary px-1 text-xs font-medium text-primary-foreground"
            >
              {hasFailure ? '!' : pending.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label={title}
        align="end"
        collisionPadding={10}
        className="w-[min(23rem,calc(100vw-20px))] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto rounded-xl text-sm wrap-anywhere"
      >
        <h2 className="font-semibold">{title}</h2>
        <p className="mt-1 text-muted-foreground" role="status">
          {summary || (query.isFetching ? 'Checking status…' : 'Status unavailable.')}
        </p>
        {filtered && (
          <p className="text-xs text-muted-foreground">Selected accounts and providers only</p>
        )}
        {meta?.total_accounts ? (
          <progress
            aria-label="Accounts indexed"
            className="mt-3 block h-1.5 w-full accent-primary"
            max={meta.total_accounts}
            value={meta.indexed_accounts ?? 0}
          />
        ) : null}
        <ul className="mt-2 divide-y">
          {[...failed, ...pending].map((a) => (
            <li key={a.account_id} className="py-3 last:pb-0">
              <AccountIdentity
                name={
                  label?.(a.account_id) ?? accountName(a.account_name, undefined, a.provider_slug)
                }
                slug={a.provider_slug}
                brand={brand?.(a.account_id)}
                wrap
              />
              <div className="mt-1 flex flex-wrap justify-between gap-x-2 text-xs text-muted-foreground tabular-nums">
                {'reason' in a ? (
                  <span>Sync failed · {a.reason}</span>
                ) : (
                  <>
                    <span>
                      {a.queued
                        ? 'Queued'
                        : `Indexing · ${a.files.toLocaleString()}${a.more ? '+' : ''} ${a.files === 1 ? 'file' : 'files'} indexed`}
                    </span>
                    {a.updated_at && Number.isFinite(Date.parse(a.updated_at)) && (
                      <time dateTime={a.updated_at}>
                        Updated {clock.format(Date.parse(a.updated_at))}
                      </time>
                    )}
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
        {sources.length > 0 && (
          <>
            <h3 className="mt-4 font-medium">Google Drive sources</h3>
            <ul className="divide-y">
              {sources.map((s) => (
                <li
                  className="py-2 text-xs"
                  key={JSON.stringify([s.account_id, s.source, s.drive_id])}
                >
                  <div className="font-medium">{originLabel(s)}</div>
                  <div className="text-muted-foreground">
                    {label?.(s.account_id) ?? names.get(s.account_id) ?? s.account_id}
                  </div>
                  <div className="mt-1 flex flex-wrap justify-between gap-x-2 tabular-nums">
                    <span>
                      {s.failure
                        ? 'Sync failed · ' + s.failure
                        : s.indexing
                          ? 'Indexing'
                          : s.indexed
                            ? 'Indexed'
                            : 'Queued'}{' '}
                      · {s.files.toLocaleString()} {s.files === 1 ? 'file' : 'files'}
                    </span>
                    {s.updated_at && Number.isFinite(Date.parse(s.updated_at)) && (
                      <time dateTime={s.updated_at}>
                        Updated {clock.format(Date.parse(s.updated_at))}
                      </time>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
