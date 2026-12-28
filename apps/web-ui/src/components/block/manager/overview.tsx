import { formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel, Button, LoadingRows } from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'

import { capacityQueries, useCapacityMutations } from '@/lib/api/queries/manager-capacity'

import AccountCapacity from './account-capacity'
import { byUrgency, needsAttention, uploadBlock } from './overview-model'
import { count, Failure, Section } from './parts'

export default function Overview({ wsId }: { wsId: string }) {
  const query = useQuery(capacityQueries.overview(wsId))
  const { refresh } = useCapacityMutations(wsId)
  if (query.isPending) return <LoadingRows label="Loading storage…" count={4} />
  if (query.isError) return <Failure error={query.error} retry={() => void query.refetch()} />
  const { totals, accounts } = query.data
  const alerts = accounts.filter(needsAttention).length
  const blocked = accounts.filter((account) => uploadBlock(account)).length
  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-4 rounded-xl border bg-card p-4 @2xl:grid-cols-4">
        {Object.entries({
          Used: `${formatBytes(totals.used_bytes)} of ${formatBytes(totals.total_bytes)}`,
          'Available for uploads': formatBytes(totals.available_bytes),
          'Reserve setting': formatBytes(totals.reserve_bytes),
          'Need attention': alerts ? count(alerts, 'account') : 'None',
        }).map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-base font-semibold tabular-nums wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
      {blocked > 0 && (
        <p role="status" className="rounded-xl border border-destructive/40 px-4 py-3">
          Uploads are blocked in {count(blocked, 'account')} to protect the reserve. The reason is
          shown on each account.
        </p>
      )}
      <Section
        title="Accounts"
        description="Totals include only accounts with a known storage limit. The reserve is the space you want to keep free, so it can be larger than what is free now."
        actions={
          accounts.length > 0 && (
            <Button
              type="button"
              variant="outline"
              disabled={refresh.isPending}
              onClick={() =>
                refresh.mutate([], {
                  onError: toastAxiosError,
                  onSuccess: (data) => {
                    const failed = data.accounts.filter((account) => account.failure).length
                    if (failed) toast.warning(`${count(failed, 'account')} could not be checked`)
                    else toast.success('Storage is up to date')
                  },
                })
              }
            >
              {refresh.isPending ? <BusyLabel>Checking accounts…</BusyLabel> : 'Check now'}
            </Button>
          )
        }
      >
        {accounts.length ? (
          <ul className="divide-y rounded-xl border bg-card">
            {byUrgency(accounts).map((account) => (
              <AccountCapacity
                key={account.account_id}
                wsId={wsId}
                account={account}
                all={accounts}
              />
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">Connect a storage account to see its usage here.</p>
        )}
      </Section>
    </div>
  )
}
