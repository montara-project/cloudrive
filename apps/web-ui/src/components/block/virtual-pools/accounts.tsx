import { formatBytes } from '@cloudrive/shared/lib'
import { Badge, Progress } from '@cloudrive/shared/ui'

import type { VirtualPool } from '@/lib/api/models/virtual-pools'

import { AccountIdentity } from '@/components/layout/account-identity'

import { MANAGED_FILES_WARNING, memberName, memberStatus, policies, ruleText } from './model'

/** Which accounts the pool uses, in order, and how it picks one. */
export function PoolAccounts({ pool }: { pool: VirtualPool }) {
  const members = [...pool.members].sort(
    (a, b) => a.priority - b.priority || a.account_id.localeCompare(b.account_id)
  )
  const names = new Map(members.map((m) => [m.account_id, memberName(m)]))
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        {policies[pool.policy].label}. {policies[pool.policy].description}
      </p>
      <ol className="divide-y overflow-hidden rounded-xl border bg-card">
        {members.map((m, i) => (
          <li
            key={m.account_id}
            className="grid min-h-[46px] items-center gap-x-4 gap-y-1 px-3 py-2 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,16rem)_12rem]"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="w-5 shrink-0 text-xs text-muted-foreground tabular-nums">
                {i + 1}
              </span>
              <span className="min-w-0 font-medium">
                <AccountIdentity wrap name={memberName(m)} slug={m.provider} />
                {m.email && m.email !== memberName(m) && (
                  <span className="block text-xs font-normal text-muted-foreground wrap-anywhere">
                    {m.email}
                  </span>
                )}
              </span>
              {m.status !== 'ok' && (
                <Badge appearance="light" variant="warning" size="sm">
                  {memberStatus[m.status]}
                </Badge>
              )}
            </div>
            <div className="space-y-1 text-xs text-muted-foreground tabular-nums">
              <p>
                {formatBytes(m.used_bytes)}
                {m.limit_bytes !== null && ` of ${formatBytes(m.limit_bytes)}`} stored ·{' '}
                {m.free_bytes === null
                  ? 'Free space unknown'
                  : `${formatBytes(m.free_bytes)} available`}
              </p>
              {m.limit_bytes !== null && m.limit_bytes > 0 && (
                <Progress
                  className="h-1"
                  aria-label={`Limit used on ${memberName(m)}`}
                  value={Math.min(100, (100 * m.used_bytes) / m.limit_bytes)}
                />
              )}
            </div>
            <p className="text-xs text-muted-foreground @2xl:text-right">
              {m.reserve_bytes ? `${formatBytes(m.reserve_bytes)} reserve` : 'Default reserve'}
              {m.limit_bytes === null && ' · No limit'}
            </p>
          </li>
        ))}
      </ol>
      <p className="rounded-lg border p-3 text-xs">{MANAGED_FILES_WARNING}</p>
      {pool.policy === 'rules' && (
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Rules, first match wins</h3>
          <ol className="divide-y rounded-xl border bg-card">
            {pool.rules.map((rule, i) => (
              <li key={i} className="px-3 py-2 wrap-anywhere">
                {ruleText(rule)}
                <span className="text-muted-foreground">
                  {' '}
                  → {names.get(rule.account_id) ?? 'Unavailable account'}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  )
}
