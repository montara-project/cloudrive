import { formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import { Badge, BusyLabel, Button, LoadingRows } from '@cloudrive/shared/ui'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { AccountIdentity } from '@/components/layout/account-identity'
import { balanceQueries, useBalanceMutations } from '@/lib/api/queries/manager-balance'

import { AccountPicker } from './account-picker'
import OwnershipList from './ownership-list'
import { Failure, More, Section, when } from './parts'
import ProposalReview from './proposal-review'
import { proposalStates } from './rebalance-model'

export default function Rebalance({
  wsId,
  owner,
  showTransfers,
}: {
  wsId: string
  owner: boolean
  showTransfers: () => void
}) {
  const accounts = useQuery(balanceQueries.policies(wsId))
  const proposals = useInfiniteQuery(balanceQueries.proposals(wsId))
  const { propose } = useBalanceMutations(wsId)
  const [source, setSource] = useState('')
  const [open, setOpen] = useState('')
  const rows = proposals.data?.pages.flat() ?? []
  const selected =
    accounts.data?.find((item) => item.account_id === source)?.account_id ??
    accounts.data?.[0]?.account_id ??
    ''
  return (
    <div className="space-y-8">
      <Section
        title="Proposals"
        description="Review large, older files and where to move them. Nothing moves until you approve."
      >
        {accounts.isPending ? (
          <LoadingRows label="Loading accounts…" count={1} />
        ) : accounts.isError ? (
          <Failure error={accounts.error} retry={() => void accounts.refetch()} />
        ) : !accounts.data.length ? (
          <p className="text-muted-foreground">
            Rebalancing needs an active Google Drive account connected at its root folder.
          </p>
        ) : (
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              propose.mutate(selected, {
                onSuccess: (proposal) => setOpen(proposal.id),
                onError: toastAxiosError,
              })
            }}
          >
            <AccountPicker
              label="Free up space in"
              accounts={accounts.data}
              value={selected}
              onChange={setSource}
              disabled={propose.isPending}
            />
            <Button
              type="submit"
              variant="primary"
              className="h-10 @max-sm:w-full"
              disabled={propose.isPending}
            >
              {propose.isPending ? <BusyLabel>Checking files…</BusyLabel> : 'Create proposal'}
            </Button>
          </form>
        )}
        {proposals.isPending ? (
          <LoadingRows label="Loading proposals…" count={3} />
        ) : proposals.isError && !rows.length ? (
          <Failure error={proposals.error} retry={() => void proposals.refetch()} />
        ) : !rows.length ? (
          <p className="text-muted-foreground">No proposals yet.</p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {rows.map((proposal) => (
              <li key={proposal.id} className="space-y-3 p-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <div className="min-w-0 flex-1 basis-52">
                    <p className="font-medium">
                      <AccountIdentity wrap name={proposal.source_name} slug="google_drive" />
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {proposal.origin === 'schedule' ? 'Scheduled' : 'Manual'} ·{' '}
                      {when(proposal.created_at)} · up to {formatBytes(proposal.estimated_bytes)}
                    </p>
                  </div>
                  <Badge
                    size="md"
                    appearance="light"
                    variant={proposal.state === 'open' ? 'warning' : 'secondary'}
                  >
                    {proposalStates[proposal.state]}
                  </Badge>
                  <Button
                    type="button"
                    variant="outline"
                    aria-expanded={open === proposal.id}
                    aria-label={`${open === proposal.id ? 'Hide' : 'Review'} proposal for ${proposal.source_name}`}
                    onClick={() => setOpen(open === proposal.id ? '' : proposal.id)}
                  >
                    {open === proposal.id
                      ? 'Hide'
                      : proposal.state === 'open'
                        ? 'Review'
                        : 'Details'}
                  </Button>
                </div>
                {open === proposal.id && (
                  <ProposalReview
                    wsId={wsId}
                    id={proposal.id}
                    owner={owner}
                    showTransfers={showTransfers}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
        <More query={proposals} />
      </Section>
      <OwnershipList wsId={wsId} owner={owner} />
    </div>
  )
}
