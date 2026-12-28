import type { features } from '@cloudrive/shared/block'
import type { ColumnDef } from '@tanstack/react-table'

import { providerBrandName, StatusBadge } from '@cloudrive/shared/block'
import { formatBytes, cn, hrefToLocation } from '@cloudrive/shared/lib'
import { IconArrowUp, IconArrowDown, IconArrowsSort } from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'
import { formatDistanceToNowStrict } from 'date-fns'

import type { Models } from '@/lib/api/models'

import { AccountIcon } from '@/components/layout/account-identity'
import { accountLabels } from '@/components/layout/account-labels'

import type { useRowActions } from './row-actions'

import { accountBrand, sourceLabel } from './storage-source'

type Account = Models.StorageAccount
type Column = ColumnDef<typeof features, Account, unknown>
const desktop = 'hidden md:table-cell'
const meta = (classes = '') => ({
  headerClassName: cn('px-1 md:px-2', classes),
  cellClassName: cn('px-1 py-1 md:px-2', classes),
})
function sortable(id: string, title: string): Column {
  return {
    id,
    accessorFn: (a) => a.id,
    sortDescFirst: false,
    header: ({ column }) => {
      const dir = column.getIsSorted()
      const Icon = dir === 'asc' ? IconArrowUp : dir === 'desc' ? IconArrowDown : IconArrowsSort
      return (
        <button
          type="button"
          className={cn('flex items-center gap-1 hover:text-primary', dir && 'text-primary')}
          onClick={() => column.toggleSorting(dir === 'asc')}
        >
          {title}
          <Icon className="size-3" />
        </button>
      )
    },
  }
}
function Usage({ usage }: { usage: Account['usage'] }) {
  if (!usage) return <span className="text-muted-foreground">Not checked</span>
  const { used_bytes: used, total_bytes: total, partial } = usage
  if (!total)
    return (
      <>
        Used {partial ? '≥ ' : ''}
        <span className="whitespace-nowrap">{formatBytes(used)}</span>
      </>
    )
  const pct = (100 * used) / total
  return (
    <div className="tabular-nums">
      {formatBytes(used)}{' '}
      <span className="text-muted-foreground max-md:block">/ {formatBytes(total)}</span>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
        <div
          className={
            pct >= 95
              ? 'h-full bg-red-500'
              : pct >= 85
                ? 'h-full bg-amber-500'
                : 'h-full bg-primary'
          }
          style={{ width: Math.min(100, pct) + '%' }}
        />
      </div>
    </div>
  )
}

export function columns(
  rows: Account[],
  providers: Models.Provider[],
  menu: ReturnType<typeof useRowActions>['menu'],
  workspace: Account[] = []
): Column[] {
  const provider = (a: Account) => providers.find((p) => p.id === a.provider_id)
  const brand = (a: Account) => providerBrandName(provider(a)?.slug, provider(a)?.name)
  const all = new Map([...workspace, ...rows].map((a) => [a.id, a]))
  const labels = accountLabels([...all.values()], providers)
  return [
    {
      ...sortable('display_name', 'Account'),
      meta: meta('pl-2 md:pl-4'),
      cell: ({ row }) => {
        const a = row.original,
          p = provider(a)
        const identity = a.source
          ? sourceLabel(a.source, a.settings?.brand)
          : a.account_email || a.external_account_id || brand(a)
        return (
          <div className="flex items-center gap-2">
            <AccountIcon
              brand={accountBrand(a, p?.slug, p?.protocol)}
              slug={p?.slug}
              provider={p?.name}
              protocol={p?.protocol}
            />
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <div className="font-semibold" title={labels.get(a.id)}>
                {a.status === 'active' && p?.is_active ? (
                  <Link
                    className="hover:text-primary hover:underline"
                    {...hrefToLocation(
                      '/drive?' +
                        new URLSearchParams({
                          org: a.organization_id,
                          ws: a.workspace_id,
                          account: a.id,
                        })
                    )}
                  >
                    {labels.get(a.id)}
                  </Link>
                ) : (
                  labels.get(a.id)
                )}
              </div>
              {!labels.get(a.id)?.includes(identity) && (
                <div className="text-xs text-muted-foreground">{identity}</div>
              )}
            </div>
          </div>
        )
      },
    },
    {
      ...sortable('provider', 'Provider'),
      meta: meta(desktop + ' w-[15%]'),
      cell: ({ row }) => brand(row.original),
    },
    {
      ...sortable('status', 'Status'),
      meta: meta(
        'w-[4.5rem] md:w-28 [&_span]:whitespace-normal [&_span]:h-auto [&_span]:wrap-anywhere max-md:[&_span]:px-1'
      ),
      cell: ({ row }) => (
        <>
          <StatusBadge value={row.original.status} />
          {row.original.status === 'expired' && (
            <div className="text-xs text-muted-foreground">Check credentials</div>
          )}
        </>
      ),
    },
    {
      ...sortable('used_bytes', 'Usage'),
      meta: meta('w-20 text-xs md:w-[19%]'),
      cell: ({ row }) => <Usage usage={row.original.usage} />,
    },
    {
      ...sortable('free_bytes', 'Free'),
      meta: meta(desktop + ' w-[10%]'),
      cell: ({ row }) => {
        const u = row.original.usage
        if (!u?.total_bytes) return '—'
        const pct = (100 * u.used_bytes) / u.total_bytes
        return (
          <span
            className={cn(
              'tabular-nums',
              pct >= 95 ? 'text-destructive' : pct >= 85 ? 'text-amber-950 dark:text-amber-200' : ''
            )}
          >
            {formatBytes(Math.max(0, u.total_bytes - u.used_bytes))}
          </span>
        )
      },
    },
    {
      ...sortable('checked_at', 'Checked'),
      meta: meta(desktop + ' w-[13%] text-xs text-muted-foreground'),
      cell: ({ row }) => {
        const date = row.original.usage?.checked_at
        return date ? (
          <time dateTime={date} title={new Date(date).toLocaleString()}>
            {formatDistanceToNowStrict(new Date(date), { addSuffix: true })}
          </time>
        ) : (
          '—'
        )
      },
    },
    {
      id: 'actions',
      header: () => null,
      meta: { headerClassName: 'w-11 p-0', cellClassName: 'p-0' },
      cell: ({ row }) => menu(row.original, labels.get(row.original.id)!, provider(row.original)),
    },
  ]
}
