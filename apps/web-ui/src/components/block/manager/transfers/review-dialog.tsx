import { formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import {
  Button,
  BusyLabel,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Label,
} from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import type { ConflictAction, TransferJob } from '@/lib/api/dtos/transfer-center'

import { rowPoolRef } from '@/lib/api/pool-ref'
import { transferQueries, useTransferMutations } from '@/lib/api/queries/transfer-center'

import { ForceMove } from './force-move'
import { ItemList } from './item-list'
import { approvable, count, reasonLabel, removal, states } from './model'
import { Problem } from './parts'
import { Space } from './space'

const pillPrimary =
  'h-11 rounded-full bg-[#0078D4] px-5 font-extrabold text-white shadow-none hover:bg-[#0069BF] sm:h-[42px]'
const pillOutline = 'h-11 rounded-full border-border px-5 font-bold shadow-none sm:h-[42px]'
const pillSmall = 'h-10 rounded-full border-border px-4 font-bold shadow-none max-sm:h-11'

export function ReviewDialog({
  wsId,
  jobId,
  close,
}: {
  wsId: string
  jobId: string
  close: () => void
}) {
  const query = useQuery(transferQueries.job(wsId, jobId))
  const job = query.data
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="scrollbar-seamless flex max-h-[calc(100dvh-24px)] w-[calc(100%-24px)] max-w-2xl flex-col gap-0 overflow-y-auto rounded-[20px] p-0 font-nunito sm:rounded-[20px] [&>button]:end-3 [&>button]:top-3 [&>button]:grid [&>button]:size-11 [&>button]:place-items-center">
        <div className="px-5 pt-5 sm:px-6 sm:pt-6">
          <DialogHeader className="mb-0 pe-10 text-start">
            <DialogTitle className="text-[22px] font-black tracking-tight sm:text-2xl">
              {job?.status === 'review' ? 'Review transfer' : 'Transfer'}
            </DialogTitle>
            <DialogDescription className="wrap-anywhere text-[15px] font-semibold text-[#526781] dark:text-muted-foreground">
              {job
                ? `${job.source.name} to ${job.destination.name} /${job.destination.key}`
                : 'Loading the transfer.'}
            </DialogDescription>
          </DialogHeader>
        </div>
        <div className="grid gap-4 px-5 pt-4 pb-5 sm:px-6">
          {query.isError && <Problem error={query.error} retry={() => void query.refetch()} />}
          {job ? (
            <Review wsId={wsId} job={job} close={close} />
          ) : (
            !query.isError && <BusyLabel>Loading…</BusyLabel>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function Review({
  wsId,
  job,
  close,
}: {
  wsId: string
  job: TransferJob
  close: () => void
}) {
  const { approve, control, forceMove, resolve } = useTransferMutations(wsId)
  // Consent covers one exact plan. A changed plan needs a new tick.
  const [agreed, setAgreed] = useState('')
  const [forced, setForced] = useState('')
  const move = job.operation === 'move'
  const busy = approve.isPending || control.isPending || forceMove.isPending || resolve.isPending
  const cancel = job.actions.includes('cancel') && (
    <Button
      type="button"
      variant="outline"
      className={pillOutline}
      disabled={busy}
      onClick={() =>
        control.mutate(
          { id: job.id, action: 'cancel' },
          { onSuccess: close, onError: toastAxiosError }
        )
      }
    >
      Cancel transfer
    </Button>
  )
  if (job.status === 'scanning')
    return (
      <>
        <div className="space-y-1 text-sm">
          <BusyLabel>Checking files…</BusyLabel>
          <p className="text-muted-foreground">
            {count(job.files_total, 'file')} and {formatBytes(job.bytes_total)} found so far. You
            can close this window. The check continues.
          </p>
        </div>
        <Footer>
          {cancel}
          <Button type="button" className={pillPrimary} onClick={close}>
            Close
          </Button>
        </Footer>
      </>
    )
  if (job.status !== 'review')
    return (
      <>
        <p role="status" className="text-sm">
          {states[job.status].label}. {job.message || reasonLabel(job.reason)}
        </p>
        <Footer>
          <Button type="button" className={pillPrimary} onClick={close}>
            Close
          </Button>
        </Footer>
      </>
    )
  const resolvable = job.actions.includes('resolve')
  const settle = (action: ConflictAction) =>
    resolve.mutate({ job, items: action }, { onError: toastAxiosError })
  const ready = approvable(job, agreed, forced)
  return (
    <>
      <dl className="grid grid-cols-3 gap-3 text-sm">
        {[
          ['Files', job.files_total.toLocaleString()],
          ['Folders', job.folders_total.toLocaleString()],
          ['Size', formatBytes(job.bytes_total)],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-lg border p-2">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <Space
        wsId={wsId}
        source={job.source.account_id}
        destination={rowPoolRef(job.destination) ?? job.destination.account_id ?? ''}
        google={job.source.provider === 'google_drive'}
        move={move}
        bytes={job.bytes_total}
        exact
        scan={{ bytes: job.destination_free_bytes, at: job.created_at }}
      />
      {(job.message || job.reason) && (
        <p role="alert" className="text-sm">
          {job.message || reasonLabel(job.reason)}
        </p>
      )}
      {job.conflicts > 0 && (
        <section aria-label="Name conflicts" className="rounded-lg border">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
            <h3 className="text-sm font-medium">
              {count(job.conflicts, 'name conflict')}
              {job.open_conflicts > 0 && `, ${job.open_conflicts} undecided`}
            </h3>
            {resolvable && job.open_conflicts > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">All undecided:</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className={pillSmall}
                  disabled={busy}
                  onClick={() => settle('rename')}
                >
                  Keep both
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className={pillSmall}
                  disabled={busy}
                  onClick={() => settle('skip')}
                >
                  Skip
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className={pillSmall}
                  disabled={busy}
                  onClick={() => settle('merge')}
                >
                  Merge folders, keep both files
                </Button>
              </div>
            )}
          </div>
          <div className="scrollbar-seamless max-h-64 overflow-y-auto">
            <ItemList wsId={wsId} job={job} filter="conflicts" empty="No open conflicts." />
          </div>
        </section>
      )}
      {job.unsupported > 0 && (
        <section aria-label="Items that cannot be transferred" className="rounded-lg border">
          <h3 className="border-b p-3 text-sm font-medium">
            {count(job.unsupported, 'item')} cannot be transferred and will stay in place
          </h3>
          <div className="scrollbar-seamless max-h-48 overflow-y-auto">
            <ItemList wsId={wsId} job={job} filter="unsupported" empty="Nothing here." />
          </div>
        </section>
      )}
      <ForceMove
        job={job}
        busy={busy}
        checking={forceMove.isPending}
        agreed={!!job.plan && forced === job.plan}
        agree={(on) => setForced(on ? job.plan : '')}
        change={(on) => {
          setAgreed('')
          setForced('')
          forceMove.mutate({ job, on }, { onError: toastAxiosError })
        }}
      />
      {move && (
        <Label className="flex items-start gap-3 rounded-lg border p-3 text-sm font-normal">
          <Checkbox
            checked={!!job.plan && agreed === job.plan}
            disabled={!job.plan || busy}
            onCheckedChange={(on) => setAgreed(on === true ? job.plan : '')}
          />
          <span>
            Each original in {job.source.name} is {removal(job.source.provider === 'google_drive')}{' '}
            after its copy is verified. Sharing links and permissions do not carry over.{' '}
            {job.source.provider !== 'google_drive' &&
              'Older versions still use storage until the bucket removes them.'}
          </span>
        </Label>
      )}
      <Footer>
        {cancel}
        <Button type="button" variant="outline" className={pillOutline} onClick={close}>
          Decide later
        </Button>
        <Button
          type="button"
          variant="primary"
          className={pillPrimary}
          disabled={!ready || busy}
          onClick={() =>
            approve.mutate(job, {
              onSuccess: () => {
                toast.success(move ? 'Move started' : 'Copy started')
                close()
              },
              onError: toastAxiosError,
            })
          }
        >
          {approve.isPending ? (
            <BusyLabel>Starting…</BusyLabel>
          ) : move ? (
            'Start moving'
          ) : (
            'Start copying'
          )}
        </Button>
      </Footer>
    </>
  )
}

const Footer = ({ children }: { children: React.ReactNode }) => (
  <div className="-mx-5 -mb-5 flex flex-wrap justify-end gap-2.5 border-t bg-[#F8FAFD] px-5 py-4 sm:-mx-6 sm:px-6 dark:bg-card">
    {children}
  </div>
)
