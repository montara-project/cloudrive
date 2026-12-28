import { axiosErrorMessage, formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import { Button, Checkbox, LoadingRows } from '@cloudrive/shared/ui'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import type { ProposalItem } from '@/lib/api/dtos/manager-balance'

import { balanceQueries, useBalanceMutations } from '@/lib/api/queries/manager-balance'

import { ConfirmDialog } from './confirm-dialog'
import OwnershipDialog from './ownership-dialog'
import { count, day, Failure, when } from './parts'
import {
  ownershipBatches,
  ownershipStates,
  proposed,
  reasonText,
  requestedFiles,
  totalSize,
} from './rebalance-model'

export default function ProposalReview({
  wsId,
  id,
  owner,
  showTransfers,
}: {
  wsId: string
  id: string
  owner: boolean
  showTransfers: () => void
}) {
  const query = useQuery(balanceQueries.proposal(wsId, id))
  const ownership = useInfiniteQuery(balanceQueries.ownership(wsId))
  const { approve, dismiss } = useBalanceMutations(wsId)
  // Everything starts selected; only exclusions are stored, so a refetch cannot add files silently.
  const [excluded, setExcluded] = useState(new Set<string>())
  const [confirming, setConfirming] = useState(false)
  const [batch, setBatch] = useState<ProposalItem[]>()
  if (query.isPending) return <LoadingRows label="Loading proposal…" count={3} />
  if (query.isError) return <Failure error={query.error} retry={() => void query.refetch()} />
  const proposal = query.data
  const requested = requestedFiles(ownership.data?.pages.flat() ?? [])
  const requestOf = (item: ProposalItem) =>
    requested.get(`${proposal.source_account_id}/${item.file_id}`)
  const included = (item: ProposalItem) => !excluded.has(item.id)
  const moves = proposed(proposal, 'transfer').filter(included)
  const shares = proposed(proposal, 'ownership').filter((i) => included(i) && !requestOf(i))
  const editable = proposal.state === 'open'
  const busy = approve.isPending || dismiss.isPending
  const items = proposal.items ?? []
  const submitted = items.some((item) => item.state === 'submitted')
  // Repeating the approval is safe: these files were already approved but not confirmed as sent.
  const stuck =
    proposal.state === 'submitted' ? items.filter((item) => item.state === 'submitting') : []
  return (
    <div className="space-y-3 border-t pt-3">
      <p className="text-muted-foreground">
        {formatBytes(proposal.used_bytes)} of {formatBytes(proposal.total_bytes)} used when checked.
        Goal: {formatBytes(proposal.target_bytes)}.
        {editable && ` Expires ${when(proposal.expires_at)}.`}
      </p>
      <ul className="divide-y rounded-lg border bg-background">
        {items.map((item) => {
          const request = requestOf(item)
          const selectable = editable && item.state === 'proposed' && !request
          return (
            <li key={item.id} className="flex items-start gap-3 p-3">
              {selectable && (
                <Checkbox
                  className="mt-0.5"
                  aria-label={`Include ${item.name}`}
                  checked={included(item)}
                  disabled={busy}
                  onCheckedChange={() => {
                    const next = new Set(excluded)
                    if (!next.delete(item.id)) next.add(item.id)
                    setExcluded(next)
                  }}
                />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-medium wrap-anywhere">{item.name}</p>
                <p className="text-xs text-muted-foreground wrap-anywhere">
                  {formatBytes(item.size_bytes)} · changed {day(item.modified_at)} · to{' '}
                  {item.destination_name}
                </p>
                <p className="text-xs text-muted-foreground">
                  {item.method === 'ownership'
                    ? 'Shared file: change the owner. Links and location stay.'
                    : item.same_folder
                      ? 'Move within the same shared folder. The link changes.'
                      : 'Move to the other account. The link changes.'}
                </p>
                {(item.reason || item.state !== 'proposed' || request) && (
                  <p className="text-xs wrap-anywhere">
                    {request
                      ? `Ownership: ${ownershipStates[request.state]}`
                      : item.state === 'skipped'
                        ? 'Skipped'
                        : item.state === 'submitted'
                          ? 'Sent to Transfers'
                          : item.state === 'submitting'
                            ? 'Sending to Transfers'
                            : ''}
                    {item.reason && !request && ` ${reasonText(item.reason)}`}
                  </p>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      <div className="flex flex-wrap gap-2">
        {moves.length > 0 && (
          <Button
            type="button"
            variant="primary"
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            Move {count(moves.length, 'file')}
          </Button>
        )}
        {owner &&
          ownershipBatches(shares).map((group) => (
            <Button
              key={group[0].id}
              type="button"
              variant="outline"
              className="h-auto min-h-9 whitespace-normal"
              disabled={busy}
              onClick={() => setBatch(group)}
            >
              Transfer ownership of {count(group.length, 'file')} to {group[0].destination_name}
            </Button>
          ))}
        {editable && (
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => dismiss.mutate(id, { onError: toastAxiosError })}
          >
            Dismiss proposal
          </Button>
        )}
        {stuck.length > 0 && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() =>
              approve.mutate(
                { id, items: stuck.map((item) => item.id) },
                { onError: toastAxiosError }
              )
            }
          >
            Finish sending {count(stuck.length, 'file')}
          </Button>
        )}
        {submitted && (
          <Button type="button" variant="outline" onClick={showTransfers}>
            View transfers
          </Button>
        )}
      </div>
      {!owner && shares.length > 0 && (
        <p className="text-muted-foreground">
          Only the organization owner can transfer file ownership.
        </p>
      )}
      {confirming && (
        <ConfirmDialog
          title={`Move ${count(moves.length, 'file')}?`}
          description={`${formatBytes(totalSize(moves))} will leave ${proposal.source_name}.`}
          confirmText="Approve move"
          pending={approve.isPending}
          disabled={!moves.length}
          close={() => {
            setConfirming(false)
            approve.reset()
          }}
          onConfirm={() =>
            approve.mutate(
              { id, items: moves.map((item) => item.id) },
              {
                onSuccess: (result) => {
                  setConfirming(false)
                  const sent = (result.items ?? []).filter(
                    (item) => item.job_id && moves.some((move) => move.id === item.id)
                  ).length
                  const message = `${count(sent, 'file')} sent to Transfers`
                  if (sent < moves.length)
                    toast.warning(`${message}. See the reasons on the other files.`)
                  else toast.success(message)
                },
              }
            )
          }
        >
          <ul className="list-disc space-y-1 pl-5">
            <li>Each file is checked again, copied, and verified first.</li>
            {moves.some((item) => item.shared) && (
              <li>People added to a file itself, not to its folder, lose access.</li>
            )}
            <li>Moved files get a new link. Old links stop working once the Trash is emptied.</li>
            <li>
              The original then goes to Trash. It still uses space in {proposal.source_name} until
              you empty that Trash.
            </li>
          </ul>
          {approve.isError && <p role="alert">{axiosErrorMessage(approve.error)}</p>}
        </ConfirmDialog>
      )}
      {batch && (
        <OwnershipDialog
          wsId={wsId}
          source={{ id: proposal.source_account_id, name: proposal.source_name }}
          items={batch}
          close={() => setBatch(undefined)}
        />
      )}
    </div>
  )
}
