import { formatBytes } from '@cloudrive/shared/lib'
import { Badge, Button, LoadingRows } from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { BalancePolicy } from '@/lib/api/dtos/manager-balance'
import type { CapacityAccount } from '@/lib/api/dtos/manager-capacity'

import { AccountIdentity } from '@/components/layout/account-identity'
import { balanceQueries } from '@/lib/api/queries/manager-balance'
import { capacityQueries } from '@/lib/api/queries/manager-capacity'

import LimitsDialog from './limits-dialog'
import { reserveNote } from './overview-model'
import { Failure, Section, when } from './parts'
import PolicyDialog from './policy-dialog'
import { lastResults } from './rebalance-model'

export default function Settings({ wsId }: { wsId: string }) {
  return (
    <div className="space-y-8">
      <Limits wsId={wsId} />
      <Rules wsId={wsId} />
    </div>
  )
}

const row = 'flex flex-wrap items-center gap-x-3 gap-y-2 p-3'

function Limits({ wsId }: { wsId: string }) {
  const query = useQuery(capacityQueries.overview(wsId))
  const [editing, setEditing] = useState<CapacityAccount>()
  return (
    <Section
      title="Reserves and alerts"
      description="Keep some space free in each account and choose when to be warned."
    >
      {query.isPending ? (
        <LoadingRows label="Loading limits…" count={3} />
      ) : query.isError ? (
        <Failure error={query.error} retry={() => void query.refetch()} />
      ) : !query.data.accounts.length ? (
        <p className="text-muted-foreground">No storage accounts connected.</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {query.data.accounts.map((account) => (
            <li key={account.account_id} className={row}>
              <div className="min-w-0 flex-1 basis-52">
                <p className="font-medium">
                  <AccountIdentity
                    wrap
                    name={account.name || account.email || 'Account'}
                    slug={account.provider}
                  />
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {account.reserve_bytes
                    ? `Keep ${formatBytes(account.reserve_bytes)} free`
                    : 'No reserve'}
                  {account.reserve_setting_bytes === null && ' (default)'} · target{' '}
                  {account.target_percent}%, warning {account.warning_percent}%, critical{' '}
                  {account.critical_percent}%
                </p>
                {reserveNote(account) && (
                  <p className="text-xs wrap-anywhere">{reserveNote(account)}</p>
                )}
              </div>
              <Button
                type="button"
                variant="outline"
                aria-label={`Edit limits for ${account.name || account.email}`}
                onClick={() => setEditing(account)}
              >
                Edit
              </Button>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <LimitsDialog wsId={wsId} account={editing} close={() => setEditing(undefined)} />
      )}
    </Section>
  )
}

function Rules({ wsId }: { wsId: string }) {
  const query = useQuery(balanceQueries.policies(wsId))
  const [editing, setEditing] = useState<BalancePolicy>()
  return (
    <Section
      title="Rebalance rules"
      description="Check accounts on a schedule and suggest files to move. You approve every proposal."
    >
      {query.isPending ? (
        <LoadingRows label="Loading rules…" count={3} />
      ) : query.isError ? (
        <Failure error={query.error} retry={() => void query.refetch()} />
      ) : !query.data.length ? (
        <p className="text-muted-foreground">
          Rules need an active Google Drive account connected at its root folder.
        </p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {query.data.map((policy) => (
            <li key={policy.account_id} className={row}>
              <div className="min-w-0 flex-1 basis-52">
                <p className="font-medium">
                  <AccountIdentity
                    wrap
                    name={policy.account_name || policy.email}
                    slug="google_drive"
                  />
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  From {policy.trigger_percent}% down to {policy.target_percent}%, every{' '}
                  {policy.interval_hours} hours, files over {formatBytes(policy.min_size_bytes)} and{' '}
                  {policy.min_age_days} days old
                </p>
                {policy.last_run_at && (
                  <p className="text-xs text-muted-foreground">
                    Last check {when(policy.last_run_at)}
                    {policy.last_result &&
                      `: ${lastResults[policy.last_result] ?? 'No result available'}`}
                  </p>
                )}
                {policy.enabled && policy.next_run_at && (
                  <p className="text-xs text-muted-foreground">
                    Next check {when(policy.next_run_at)}
                  </p>
                )}
              </div>
              <Badge
                size="md"
                appearance="light"
                variant={policy.enabled ? 'success' : 'secondary'}
              >
                {policy.enabled ? 'On' : 'Off'}
              </Badge>
              <Button
                type="button"
                variant="outline"
                aria-label={`Edit rule for ${policy.account_name || policy.email}`}
                onClick={() => setEditing(policy)}
              >
                Edit
              </Button>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <PolicyDialog
          wsId={wsId}
          policy={editing}
          accounts={query.data ?? []}
          close={() => setEditing(undefined)}
        />
      )}
    </Section>
  )
}
