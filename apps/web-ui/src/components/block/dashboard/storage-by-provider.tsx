import ProviderIcon from '@cloudrive/shared/block/provider-icon'
import { formatBytes, hrefToLocation } from '@cloudrive/shared/lib'
import { IconChevronRight, IconPlus } from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'

import type { ProviderUsage } from './dashboard-model'

import { plural } from './dashboard-model'

/** Each provider's bar segment and legend dot share this one color. */
const PROVIDER_COLORS = ['#1478D7', '#0DA29E', '#8668D7', '#E8A33A', '#C2417F', '#5B7F3A']

/**
 * Storage splits the workspace total per provider, with the used bar above it
 * drawn from the same numbers so the legend and the segments can never
 * disagree. "Quota unknown" is its own state: an account with no reported
 * limit is not an account with no space.
 */
export default function StorageByProvider({
  groups,
  used,
  accountTotal,
  onConnect,
}: {
  groups: ProviderUsage[]
  used: number
  accountTotal: number
  onConnect: () => void
}) {
  const drawn = groups.reduce((sum, group) => sum + (group.measured ? group.used : 0), 0)

  return (
    <section className="flex min-w-0 flex-col rounded-xl border bg-card">
      <header className="flex items-center justify-between gap-3 border-b px-4 py-3.5 md:px-5">
        <h2 className="font-extrabold text-foreground">Storage</h2>
        <Link
          {...hrefToLocation('/storage')}
          className="rounded-md text-sm text-[#006AC0] dark:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          Manage storage
        </Link>
      </header>

      <div className="flex flex-col gap-3 border-b px-4 py-4 md:px-5">
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0">
          {accountTotal ? (
            <>
              <span className="text-[31px] leading-[1.2] font-black tracking-[-0.9px] text-foreground tabular-nums">
                {formatBytes(used)}
              </span>
              <span className="text-[15px] font-bold text-muted-foreground">
                used across {plural(accountTotal, 'account')}
              </span>
            </>
          ) : (
            <span className="text-[15px] font-extrabold text-foreground">No storage connected</span>
          )}
        </p>
        <div
          aria-hidden="true"
          className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-[4px] bg-muted"
        >
          {drawn > 0 ? (
            groups.map((group, index) =>
              group.measured && group.used > 0 ? (
                <span
                  key={group.id}
                  style={{
                    width: ((group.used / drawn) * 100).toFixed(3) + '%',
                    backgroundColor: PROVIDER_COLORS[index % PROVIDER_COLORS.length],
                  }}
                  className="h-full"
                />
              ) : null
            )
          ) : (
            <span className="h-full w-full bg-border" />
          )}
        </div>
      </div>

      {groups.length ? (
        <ul className="flex flex-col">
          {groups.map((group, index) => (
            <li key={group.id} className="border-b last:border-b-0">
              <Link
                {...hrefToLocation('/storage?provider=' + encodeURIComponent(group.id))}
                className="group flex items-center gap-3 px-4 py-3 hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset md:px-5"
              >
                <ProviderIcon slug={group.slug} protocol={group.protocol} className="size-6" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-extrabold text-[#14243D] wrap-anywhere dark:text-foreground">
                    {group.name}
                  </span>
                  <span className="block text-xs font-semibold text-muted-foreground">
                    {plural(group.accounts, 'account')}
                  </span>
                </span>
                <span className="text-right">
                  <span className="flex items-center justify-end gap-1.5 text-[15px] font-extrabold text-[#14243D] dark:text-foreground tabular-nums">
                    <span
                      aria-hidden="true"
                      style={{ backgroundColor: PROVIDER_COLORS[index % PROVIDER_COLORS.length] }}
                      className="inline-block size-2 rounded-full"
                    />
                    {group.measured ? formatBytes(group.used) : '—'}
                  </span>
                  <span className="block text-xs font-semibold text-muted-foreground">
                    {group.total > 0 ? `of ${formatBytes(group.total)}` : 'Quota unknown'}
                  </span>
                </span>
                <IconChevronRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-6 text-sm font-semibold text-muted-foreground md:px-5">
          Connect an account to see how its storage is used.
        </p>
      )}

      <div className="mt-auto border-t px-4 py-3 md:px-5">
        <button
          type="button"
          onClick={onConnect}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-md text-sm font-extrabold text-[#006AC0] dark:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          Connect another account
          <IconPlus aria-hidden="true" className="size-4" />
        </button>
      </div>
    </section>
  )
}
