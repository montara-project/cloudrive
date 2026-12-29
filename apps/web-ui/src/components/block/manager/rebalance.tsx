import { formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import { Badge, BusyLabel, Button, LoadingRows } from '@cloudrive/shared/ui'
import { IconPlus } from '@tabler/icons-react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { balanceQueries, useBalanceMutations } from '@/lib/api/queries/manager-balance'

import { AccountPicker } from './account-picker'
import { FirstConnection } from './first-connection'
import OwnershipList from './ownership-list'
import { Failure, More, when } from './parts'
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
  const [open, setOpen] = useState<string>()
  const rows = proposals.data?.pages.flat() ?? []
  const selected =
    accounts.data?.find((item) => item.account_id === source)?.account_id ??
    accounts.data?.[0]?.account_id ??
    ''
  const active = open ?? rows.find((row) => row.state === 'open')?.id
  const ownership = useInfiniteQuery(balanceQueries.ownership(wsId))
  if (
    accounts.isSuccess &&
    !accounts.data.length &&
    proposals.isSuccess &&
    !rows.length &&
    ownership.isSuccess &&
    !ownership.data.pages.some((page) => page.length)
  )
    return <FirstConnection tab="rebalance" wsId={wsId} />
  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-extrabold">Proposals</h2>
          {accounts.isPending ? (
            <LoadingRows label="Loading accounts…" count={1} />
          ) : accounts.isError ? (
            <Failure error={accounts.error} retry={() => void accounts.refetch()} />
          ) : !accounts.data.length ? (
            <p className="text-muted-foreground">
              Rebalancing needs an active Google Drive account connected at its root folder.
            </p>
          ) : (
            <div className="flex flex-wrap items-end gap-3">
              <AccountPicker
                label="Free up space in"
                accounts={accounts.data}
                value={selected}
                onChange={setSource}
                disabled={propose.isPending}
              />
              <Button
                onClick={() => {
                  propose.mutate(selected, {
                    onSuccess: (proposal) => setOpen(proposal.id),
                    onError: toastAxiosError,
                  })
                }}

                variant="primary"
                className="h-10 rounded-full bg-[#0078d4] px-5 font-bold text-white hover:bg-blue-700"
                disabled={propose.isPending}
              >
                {propose.isPending ? (
                  <BusyLabel>Checking files…</BusyLabel>
                ) : (
                  <>
                    <IconPlus />
                    Create proposal
                  </>
                )}
              </Button>
            </div>
          )}
        </div>
        {proposals.isPending ? (
          <LoadingRows label="Loading proposals…" count={3} />
        ) : proposals.isError && !rows.length ? (
          <Failure error={proposals.error} retry={() => void proposals.refetch()} />
        ) : !rows.length ? (
          <p className="text-muted-foreground">No proposals yet.</p>
        ) : (
          <ul className="space-y-3">
            {rows.map((proposal) => (
              <li key={proposal.id} className="overflow-hidden rounded-2xl border">
                {active !== proposal.id && (
                  <div className="flex flex-wrap items-center gap-3 p-4">
                    <strong className="mr-auto wrap-anywhere">
                      {proposal.source_name} · {formatBytes(proposal.estimated_bytes)}
                    </strong>
                    <Badge appearance="light">{proposalStates[proposal.state]}</Badge>
                    <span className="text-muted-foreground">{when(proposal.created_at)}</span>
                    <Button variant="outline" onClick={() => setOpen(proposal.id)}>
                      {proposal.state === 'open' ? 'Review' : 'Details'}
                    </Button>
                  </div>
                )}
                {active === proposal.id && (
                  <ProposalReview
                    collapse={() => setOpen('')}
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
      </section>
      <OwnershipList wsId={wsId} owner={owner} />
    </div>
  )
}
