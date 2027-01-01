import { formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import { Badge, BusyLabel, Button, LoadingRows } from '@cloudrive/shared/ui'
import {
  IconArrowRight,
  IconInfoCircle,
  IconPlus,
  IconScale,
  IconShieldCheck,
} from '@tabler/icons-react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useState, type ComponentProps } from 'react'

import { PageEmpty } from '@/components/block/common/page-status'
import { balanceQueries, useBalanceMutations } from '@/lib/api/queries/manager-balance'

import { AccountPicker } from './account-picker'
import { FirstConnection } from './first-connection'
import { ProviderLogo } from './manager-account'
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
  const archive = !!accounts.data?.find((item) => item.account_id === selected)
    ?.archive_target_account_id
  const active = open ?? rows.find((row) => row.state === 'open')?.id
  const ownership = useInfiniteQuery(balanceQueries.ownership(wsId))
  const showSetup =
    proposals.isSuccess && !rows.length && accounts.isSuccess && !!accounts.data.length
  const create = () =>
    propose.mutate(selected, {
      onSuccess: (proposal) => setOpen(proposal.id),
      onError: toastAxiosError,
    })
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
    <div className="@container space-y-6">
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-extrabold text-foreground">Proposals</h2>
          {accounts.isPending ? (
            <LoadingRows label="Loading accounts…" count={1} />
          ) : accounts.isError ? (
            <Failure error={accounts.error} retry={() => void accounts.refetch()} />
          ) : !accounts.data.length ? (
            <p className="text-muted-foreground">
              Rebalancing needs an active Google Drive account connected at its root folder.
            </p>
          ) : showSetup ? null : (
            <div className="flex flex-wrap items-end gap-3">
              <AccountPicker
                label="Free up space in"
                accounts={accounts.data}
                value={selected}
                onChange={setSource}
                disabled={propose.isPending}
              />
              <Button
                onClick={create}
                variant="primary"
                className="h-10 rounded-full bg-[#0078d4] px-5 font-bold text-white hover:bg-blue-700"
                disabled={propose.isPending}
              >
                {propose.isPending ? (
                  <BusyLabel>Checking files…</BusyLabel>
                ) : (
                  <>
                    <IconPlus />
                    {archive ? 'Preview archive' : 'Create proposal'}
                  </>
                )}
              </Button>
            </div>
          )}
        </div>
        {proposals.isPending ? (
          <LoadingRows label="Loading proposals…" count={3} />
        ) : proposals.isError && !rows.length ? (
          <Failure error={proposals.error} retry={() => void proposals.refetch()} size="section" />
        ) : !rows.length ? (
          showSetup ? (
            <FirstProposalSetup
              accounts={accounts.data ?? []}
              value={selected}
              onChange={setSource}
              disabled={propose.isPending}
              onCreate={create}
              archive={archive}
            />
          ) : (
            <PageEmpty icon={IconScale} message="No proposals yet." size="section" />
          )
        ) : (
          <ul className="space-y-3">
            {rows.map((proposal) => (
              <li key={proposal.id} className="overflow-hidden rounded-2xl border">
                {active !== proposal.id && (
                  <div className="flex flex-wrap items-center gap-3 p-4">
                    <strong className="mr-auto wrap-anywhere">
                      {proposal.source_name} · {formatBytes(proposal.estimated_bytes)}
                    </strong>
                    {proposal.kind === 'archive' && <Badge appearance="light">Archive</Badge>}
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

const example = [
  {
    name: 'Raw footage',
    fromGB: 196,
    toGB: 160,
    totalGB: 200,
    delta: '−36 GB',
    transfer: '#f1ac41',
    fromClass: 'text-[#c13c31] dark:text-[#ff8a7a]',
    toClass: 'text-[#087958] dark:text-[#3ecf9a]',
    deltaClass: 'text-[#965000] dark:text-[#f5b04c]',
  },
  {
    name: 'Studio',
    fromGB: 138,
    toGB: 174,
    totalGB: 200,
    delta: '+36 GB',
    transfer: '#00a58b',
    fromClass: 'text-muted-foreground',
    toClass: 'text-[#9c5500] dark:text-[#f5b04c]',
    deltaClass: 'text-[#087958] dark:text-[#3ecf9a]',
  },
]

function FirstProposalSetup({
  accounts,
  value,
  onChange,
  disabled,
  onCreate,
  archive,
}: {
  accounts: ComponentProps<typeof AccountPicker>['accounts']
  value: string
  onChange: (id: string) => void
  disabled: boolean
  onCreate: () => void
  archive: boolean
}) {
  return (
    <div className="flex flex-col gap-4 rounded-[15px] border border-[#dfe7f0] bg-card p-4 @4xl:flex-row dark:border-border">
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-[26px] px-2 py-6 @sm:px-8">
        <div className="space-y-[9px]">
          <h3 className="text-[25px] leading-tight font-black tracking-tight text-foreground">
            No proposals yet
          </h3>
          <p className="max-w-[548px] text-base leading-relaxed font-semibold text-muted-foreground">
            Choose a Google Drive account. Cloudrive will suggest files to move to another account
            and show how much space you could free up.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1 basis-64">
            <AccountPicker
              stacked
              label="Free up space in"
              accounts={accounts}
              value={value}
              onChange={onChange}
              disabled={disabled}
            />
          </div>
          <Button
            onClick={onCreate}
            variant="primary"
            className="h-11 rounded-full bg-[#0078d4] px-5 font-bold text-white hover:bg-blue-700"
            disabled={disabled}
          >
            {disabled ? (
              <BusyLabel>Checking files…</BusyLabel>
            ) : (
              <>
                <IconPlus />
                {archive ? 'Preview archive' : 'Create proposal'}
              </>
            )}
          </Button>
        </div>
        <p className="flex items-center gap-[9px] text-sm font-bold text-muted-foreground">
          <IconShieldCheck
            size={18}
            className="shrink-0 text-[#087958] dark:text-[#3ecf9a]"
            aria-hidden
          />
          Cloudrive only moves files you approve.
        </p>
      </div>
      <div className="flex flex-col gap-[22px] rounded-xl bg-[#f3f8fe] p-[28px_32px] dark:bg-[#14294a] @4xl:w-[47.7%] @4xl:max-w-[602px] @4xl:shrink-0">
        <p className="flex items-center gap-2.5 text-lg font-extrabold text-foreground">
          <IconScale
            size={21}
            className="shrink-0 text-[#006dc5] dark:text-[#7db9ff]"
            aria-hidden
          />
          Example: move 36 GB
        </p>
        {example.map((row, index) => (
          <div key={row.name}>
            {index > 0 && <div className="mb-[22px] h-px bg-[#d9e5f2] dark:bg-white/10" />}
            <div className="space-y-[9px]">
              <p className="flex items-center gap-2.5">
                <ProviderLogo slug="google_drive" />
                <span className="text-base font-extrabold text-foreground">{row.name}</span>
                <span className="ml-auto flex items-center gap-2">
                  <span className={'text-[15px] font-extrabold ' + row.fromClass}>
                    {Math.round((row.fromGB / row.totalGB) * 100)}%
                  </span>
                  <IconArrowRight size={16} className="text-muted-foreground" aria-hidden />
                  <span className={'text-[17px] font-black ' + row.toClass}>
                    {Math.round((row.toGB / row.totalGB) * 100)}%
                  </span>
                </span>
              </p>
              <p className="flex h-2.5 overflow-hidden rounded-full bg-[#dde7f2] dark:bg-white/10">
                <span
                  className="h-full bg-[#1987de]"
                  style={{ width: `${(row.toGB / row.totalGB) * 100}%` }}
                />
                <span
                  className="h-full"
                  style={{
                    background: row.transfer,
                    width: `${(Math.abs(row.toGB - row.fromGB) / row.totalGB) * 100}%`,
                  }}
                />
              </p>
              <p className="flex items-center text-sm font-bold text-muted-foreground">
                {row.fromGB} GB → {row.toGB} GB of {row.totalGB} GB
                <span className={'ml-auto font-extrabold ' + row.deltaClass}>{row.delta}</span>
              </p>
            </div>
          </div>
        ))}
        <p className="flex gap-2 text-sm font-semibold text-muted-foreground">
          <IconInfoCircle size={16} className="mt-0.5 shrink-0" aria-hidden />
          Space is freed up when you empty the source account’s Trash.
        </p>
      </div>
    </div>
  )
}
