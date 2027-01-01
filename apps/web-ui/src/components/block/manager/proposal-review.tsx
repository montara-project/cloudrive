import { axiosErrorMessage, formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import { Button, Checkbox, LoadingRows } from '@cloudrive/shared/ui'
import { IconArrowRight, IconInfoCircle } from '@tabler/icons-react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import type { ProposalItem } from '@/lib/api/dtos/manager-balance'

import { balanceQueries, useBalanceMutations } from '@/lib/api/queries/manager-balance'
import { capacityQueries } from '@/lib/api/queries/manager-capacity'

import FileIcon from '../dashboard/file-icon'
import { ConfirmDialog } from './confirm-dialog'
import { ProviderLogo } from './manager-account'
import OwnershipDialog from './ownership-dialog'
import { count, day, Failure, when } from './parts'
import {
  proposalStates,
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
  collapse,
  showTransfers,
}: {
  wsId: string
  id: string
  owner: boolean
  collapse: () => void
  showTransfers: () => void
}) {
  const capacity = useQuery(capacityQueries.overview(wsId))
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

  const eligible = items.filter((i) => editable && i.state === 'proposed' && !requestOf(i))
  const eligibleItems = new Set(eligible)
  const selected = eligible.filter(included)
  const groups = Array.from(new Set(selected.map((i) => i.destination_account_id)))
  const delta = totalSize(selected)
  const archive = proposal.kind === 'archive'
  const row =
    'grid grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-3 px-5 @3xl:grid-cols-[1rem_minmax(0,2.3fr)_1fr_1fr_0.8fr_5rem]'
  return (
    <div>
      <button
        className="flex w-full flex-wrap items-center gap-3 px-5 py-4 text-left"
        onClick={collapse}
        aria-expanded
      >
        <strong className="text-lg font-extrabold wrap-anywhere">
          {moves.length && !shares.length
            ? (archive ? 'Archive ' : 'Move ') +
              formatBytes(delta) +
              ' to ' +
              (groups.length === 1 ? moves[0].destination_name : count(groups.length, 'account'))
            : proposal.source_name}
        </strong>
        <span className="rounded-lg bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-200">
          {proposalStates[proposal.state]}
        </span>
        <span className="ml-auto text-[13px] text-muted-foreground">
          {proposal.origin === 'schedule' ? 'Scheduled' : 'Created'} {when(proposal.created_at)}
        </span>
      </button>
      {archive && (
        <p className="px-5 pb-4 text-muted-foreground">
          {count(proposal.matched_files, 'file')} ({formatBytes(proposal.matched_bytes)}) in{' '}
          {proposal.source_name} match the rule. This preview lists {items.length} that can move.
          Shared files stay where they are.
        </p>
      )}
      <div className="flex flex-col items-center gap-3 px-5 pb-5 @2xl:flex-row">
        <Projection
          name={proposal.source_name}
          used={proposal.used_bytes}
          total={proposal.total_bytes}
          change={-delta}
        />
        {groups.length > 0 && (
          <IconArrowRight className="size-10 shrink-0 rounded-full bg-blue-50 p-2 text-blue-600 dark:bg-blue-950 dark:text-blue-400 @max-2xl:rotate-90" />
        )}
        <div className="grid w-full flex-1 gap-2">
          {groups.map((dest) => {
            const account = capacity.data?.accounts.find((a) => a.account_id === dest)
            const group = selected.filter((i) => i.destination_account_id === dest)
            return (
              <Projection
                key={dest}
                slug={group[0].destination_provider}
                name={group[0].destination_name}
                used={account?.used_bytes ?? null}
                total={account?.total_bytes ?? null}
                change={totalSize(group)}
              />
            )
          })}
        </div>
      </div>
      <div
        className={
          row + ' min-h-10 border-y bg-muted/50 text-[13px] font-semibold text-muted-foreground'
        }
      >
        <Checkbox
          aria-label="Select proposed files"
          className="size-4 rounded"
          disabled={busy || !eligible.length}
          checked={
            !selected.length ? false : selected.length === eligible.length ? true : 'indeterminate'
          }
          onCheckedChange={(v) => setExcluded(v ? new Set() : new Set(eligible.map((i) => i.id)))}
        />
        <span>File name</span>
        <span className="@max-3xl:hidden">Last modified</span>
        <span className="@max-3xl:hidden">Destination</span>
        <span className="@max-3xl:hidden">Action</span>
        <span>Size</span>
      </div>
      <ul className="divide-y">
        {items.map((item) => {
          const request = requestOf(item)
          const action =
            item.method === 'ownership'
              ? 'Change owner'
              : item.same_folder
                ? 'Move in folder'
                : 'Move'
          return (
            <li key={item.id} className={row + ' min-h-[52px] py-2'}>
              <Checkbox
                className="size-4 rounded"
                aria-label={'Include ' + item.name}
                checked={eligibleItems.has(item) && included(item)}
                disabled={busy || !eligibleItems.has(item)}
                onCheckedChange={() => {
                  const next = new Set(excluded)
                  if (!next.delete(item.id)) next.add(item.id)
                  setExcluded(next)
                }}
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <FileIcon fileName={item.name} className="size-6 bg-transparent" />
                  <strong className="truncate" title={item.name}>
                    {item.name}
                  </strong>
                </div>
                <p className="text-xs text-muted-foreground wrap-anywhere @3xl:hidden">
                  {day(item.modified_at)} · {action} → {item.destination_name}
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
              <span className="text-[13px] text-muted-foreground @max-3xl:hidden">
                {day(item.modified_at)}
              </span>
              <span className="flex items-center gap-2 truncate @max-3xl:hidden">
                <ProviderLogo slug={item.destination_provider ?? 'google_drive'} />
                {item.destination_name}
              </span>
              <span className="@max-3xl:hidden">{action}</span>
              <strong>{formatBytes(item.size_bytes)}</strong>
            </li>
          )
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-3 border-t p-5">
        <div className="mr-auto flex items-center gap-3 text-[13px]">
          <IconInfoCircle className="shrink-0 text-primary" size={18} />
          <div>
            <strong>Moved files get new links. Originals go to Trash after verification.</strong>
            <p className="text-muted-foreground">
              Space becomes available when you empty Trash.{' '}
              {editable && 'Expires ' + when(proposal.expires_at)}
            </p>
          </div>
        </div>
        {moves.length > 0 && (
          <Button
            type="button"
            variant="primary"
            className="order-last h-10 rounded-full bg-[#0078d4] px-5 text-white hover:bg-blue-700"
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            <IconArrowRight />
            Review {count(moves.length, 'file')}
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
            variant="outline"
            className="h-10 rounded-full border-border shadow-none"
            disabled={busy}
            onClick={() => dismiss.mutate(id, { onError: toastAxiosError })}
          >
            Dismiss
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
          title={`${archive ? 'Archive' : 'Move'} ${count(moves.length, 'file')}?`}
          description={`${formatBytes(totalSize(moves))} will leave ${proposal.source_name}.`}
          confirmText={archive ? 'Approve archive' : 'Approve move'}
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

function Projection({
  slug,
  name,
  used,
  total,
  change,
}: {
  slug?: string | null
  name: string
  used: number | null
  total: number | null
  change: number
}) {
  const after = used === null ? null : Math.max(0, used + change)
  const pct = (v: number | null) => (v !== null && total ? Math.round((v / total) * 100) : null)
  const before = pct(used),
    next = pct(after)
  return (
    <div className="w-full min-w-0 flex-1 space-y-2 rounded-xl bg-muted/50 p-4">
      <div className="flex items-center gap-2">
        <ProviderLogo slug={slug ?? 'google_drive'} />
        <strong className="mr-auto truncate text-base">{name}</strong>
        {before !== null && next !== null && (
          <>
            <strong className={before >= 95 ? 'text-red-600 dark:text-red-400' : ''}>
              {before}%
            </strong>
            <IconArrowRight size={15} />
            <strong
              className={
                next >= 85
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-emerald-700 dark:text-emerald-300'
              }
            >
              {next}%
            </strong>
          </>
        )}
      </div>
      {before !== null && next !== null && (
        <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
          <span className="bg-[#1087dd]" style={{ width: Math.min(before, next) + '%' }} />
          <span
            className={change < 0 ? 'bg-amber-400' : 'bg-emerald-600'}
            style={{ width: Math.abs(next - before) + '%' }}
          />
        </div>
      )}
      <div className="flex flex-wrap justify-between text-[13px] text-muted-foreground">
        <span>
          {used !== null && `${formatBytes(used)} → ${formatBytes(after)}`}
          {!!total && ` of ${formatBytes(total)}`}
        </span>
        <strong
          className={
            change < 0
              ? 'text-amber-700 dark:text-amber-300'
              : 'text-emerald-700 dark:text-emerald-300'
          }
        >
          {change < 0 ? '−' : '+'}
          {formatBytes(Math.abs(change))}
        </strong>
      </div>
    </div>
  )
}
