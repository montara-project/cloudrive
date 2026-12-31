import { formatBytes } from '@cloudrive/shared/lib'
import { Progress } from '@cloudrive/shared/ui'

import type { VirtualPool } from '@/lib/api/models/virtual-pools'

import { AccountIdentity } from '@/components/layout/account-identity'

import { listHeader } from '../drive/shared-controls'
import { freeSpace, poolHeading, Status } from '../pools/pool-parts'
import { MANAGED_FILES_WARNING, memberName, memberStatus, policies, ruleText } from './model'
import { WarningNote } from './problem'

const columns =
  'gap-x-4 px-4 @min-[52rem]:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,0.8fr)]'

function Position({ value }: { value: number }) {
  return (
    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-[13px] font-extrabold text-primary tabular-nums">
      {value}
    </span>
  )
}

/** Which accounts the pool uses, in order, and how it picks one. */
export function PoolAccounts({ pool }: { pool: VirtualPool }) {
  const members = [...pool.members].sort(
    (a, b) => a.priority - b.priority || a.account_id.localeCompare(b.account_id)
  )
  const accounts = new Map(members.map((m) => [m.account_id, m]))
  return (
    <div className="space-y-6">
      <section className="space-y-3.5">
        <div>
          <h2 className={poolHeading}>Accounts</h2>
          <p className="mt-1 text-muted-foreground">
            {policies[pool.policy].label}. {policies[pool.policy].description}
          </p>
        </div>
        <div className="rounded-[15px] border">
          <div
            aria-hidden
            className={`${listHeader} ${columns} hidden rounded-t-[14px] @min-[52rem]:grid`}
          >
            <span>Account</span>
            <span>Status</span>
            <span>Stored by this pool</span>
            <span>Free space</span>
            <span>Reserve</span>
          </div>
          <ol className="divide-y">
            {members.map((m, i) => {
              const name = memberName(m)
              return (
                <li
                  key={m.account_id}
                  className={
                    columns +
                    ' grid min-h-[68px] items-center gap-y-2 py-3 wrap-anywhere last:rounded-b-[14px] hover:bg-primary/5 @max-[52rem]:grid-cols-2'
                  }
                >
                  <div className="flex min-w-0 items-center gap-3 @max-[52rem]:col-span-2">
                    <Position value={i + 1} />
                    <div className="min-w-0">
                      <p className="text-[15px] font-extrabold">
                        <AccountIdentity wrap name={name} slug={m.provider} />
                      </p>
                      {m.email && m.email !== name && (
                        <p className="text-[13px] text-muted-foreground">{m.email}</p>
                      )}
                    </div>
                  </div>
                  <Status
                    ready={m.status === 'ok'}
                    label={m.status === 'ok' ? 'Ready' : memberStatus[m.status]}
                  />
                  <div className="space-y-1.5 tabular-nums">
                    <p>
                      <span className="font-bold">{formatBytes(m.used_bytes)}</span>
                      <span className="@min-[52rem]:sr-only"> stored</span>
                      <span className="text-muted-foreground">
                        {m.limit_bytes === null
                          ? ' · No limit'
                          : ` of ${formatBytes(m.limit_bytes)}`}
                      </span>
                    </p>
                    {m.limit_bytes !== null && m.limit_bytes > 0 && (
                      <Progress
                        className="max-w-[198px]"
                        indicatorClassName="bg-[#3294e7]"
                        aria-label={`Limit used on ${name}`}
                        value={Math.min(100, (100 * m.used_bytes) / m.limit_bytes)}
                      />
                    )}
                  </div>
                  <span className="font-bold tabular-nums">
                    {freeSpace(m.free_bytes)}
                    <span className="@min-[52rem]:sr-only">
                      {m.free_bytes === null ? ' free space' : ' free'}
                    </span>
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {m.reserve_bytes ? formatBytes(m.reserve_bytes) : 'Default'}
                    <span className="@min-[52rem]:sr-only"> reserve</span>
                  </span>
                </li>
              )
            })}
          </ol>
        </div>
      </section>
      {pool.policy === 'rules' && (
        <section className="space-y-3.5">
          <div>
            <h2 className={poolHeading}>Rules</h2>
            <p className="mt-1 text-muted-foreground">The first rule that matches a file wins.</p>
          </div>
          <ol className="divide-y rounded-[15px] border">
            {pool.rules.map((rule, i) => {
              const account = accounts.get(rule.account_id)
              return (
                <li
                  key={i}
                  className="flex min-h-[56px] flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 wrap-anywhere"
                >
                  <Position value={i + 1} />
                  <span className="min-w-0 flex-1 basis-48 font-bold">{ruleText(rule)}</span>
                  <span className="text-muted-foreground">
                    <span className="sr-only">Stored on </span>
                    {account ? (
                      <AccountIdentity wrap name={memberName(account)} slug={account.provider} />
                    ) : (
                      'Unavailable account'
                    )}
                  </span>
                </li>
              )
            })}
          </ol>
        </section>
      )}
      <WarningNote>{MANAGED_FILES_WARNING}</WarningNote>
    </div>
  )
}
