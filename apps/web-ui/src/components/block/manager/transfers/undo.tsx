import { axiosErrorMessage, toastAxiosError } from '@cloudrive/shared/lib'
import { Checkbox, Label, LoadingRows, Progress } from '@cloudrive/shared/ui'
import { IconPlayerStop } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import type { TransferJob } from '@/lib/api/dtos/transfer-center'

import {
  isRestoring,
  transferQueries,
  useTransferMutations,
} from '@/lib/api/queries/transfer-center'

import { ConfirmDialog } from '../confirm-dialog'
import { count, reasonLabel } from './model'
import { IconAction, Problem } from './parts'

const titles = {
  queued: 'Restoring originals',
  running: 'Restoring originals',
  completed: 'Originals restored',
  completed_with_errors: 'Some originals were not restored',
  failed: 'Restore failed',
  canceled: 'Restore stopped',
}

export function UndoStatus({ wsId, job }: { wsId: string; job: TransferJob }) {
  const { control } = useTransferMutations(wsId)
  const { undo } = job
  if (!undo) return null
  const restoring = isRestoring(job)
  const bad = undo.status === 'failed' || undo.failed > 0
  return (
    <div className="space-y-1 text-xs">
      <p role="status" className={bad ? 'text-destructive' : undefined}>
        {titles[undo.status]}: {undo.done.toLocaleString()} of{' '}
        {count(undo.total, 'file or folder', 'files and folders')}
        {undo.failed > 0 && `, ${undo.failed} not restored`}.
      </p>
      {restoring && undo.total > 0 && (
        <Progress
          aria-label="Restore progress"
          value={Math.min(99, Math.floor((100 * undo.done) / undo.total))}
        />
      )}
      {(undo.message || undo.reason) && (
        <p className="wrap-anywhere">{undo.message || reasonLabel(undo.reason)}</p>
      )}
      <p className="text-muted-foreground">The copies in {job.destination.name} stay in place.</p>
      {(undo.status === 'queued' || undo.status === 'running') && (
        <IconAction
          label="Stop restoring"
          name={job.source.name}
          variant="outline"
          disabled={control.isPending}
          onClick={() =>
            control.mutate({ id: undo.job_id, action: 'cancel' }, { onError: toastAxiosError })
          }
        >
          <IconPlayerStop />
        </IconAction>
      )}
    </div>
  )
}

export function UndoDialog({
  wsId,
  jobId,
  close,
}: {
  wsId: string
  jobId: string
  close: () => void
}) {
  // The list can be old. Consent is given on the state the server reports now.
  const query = useQuery(transferQueries.job(wsId, jobId))
  const { undo } = useTransferMutations(wsId)
  // Sending again after a lost reply must find the same restore.
  const [key] = useState(() => crypto.randomUUID())
  // A fast second click arrives before the pending state renders.
  const sending = useRef(false)
  const [agreed, setAgreed] = useState(false)
  const job = query.data
  const allowed = !!job?.actions.includes('undo')
  return (
    <ConfirmDialog
      title="Restore originals?"
      description="The moved originals return to their old place. Their copies are not changed."
      confirmText="Restore originals"
      pending={undo.isPending}
      disabled={!agreed || !allowed || query.isFetching || query.isError}
      close={close}
      onConfirm={() => {
        if (sending.current) return
        sending.current = true
        undo.mutate(
          { id: jobId, key },
          {
            onSuccess: () => {
              toast.success('Restore started')
              close()
            },
            onSettled: () => {
              sending.current = false
            },
          }
        )
      }}
    >
      {query.isError ? (
        <Problem error={query.error} retry={() => void query.refetch()} />
      ) : !job ? (
        <LoadingRows label="Checking the transfer…" count={2} />
      ) : !allowed ? (
        <p role="alert" className="text-sm">
          {isRestoring(job)
            ? 'A restore is already running. Close this window to follow it.'
            : 'These originals cannot be restored now.'}
        </p>
      ) : (
        <>
          <ul className="list-disc space-y-1 ps-5 text-sm wrap-anywhere">
            {job.undo_available !== undefined && (
              <li>
                {count(job.undo_available, 'original file or folder', 'original files and folders')}{' '}
                will return to {job.source.name}.
              </li>
            )}
            {!!job.undo_blocked && (
              <li>
                {count(job.undo_blocked, 'original file or folder', 'original files and folders')}{' '}
                cannot be restored and will be left out.
              </li>
            )}
            <li>
              The copies in {job.destination.name} stay. You will have both, and both use storage.
            </li>
            <li>
              Nothing is overwritten. An original that is no longer safe to restore is left as it
              is.
            </li>
          </ul>
          <Label className="flex items-start gap-3 rounded-lg border p-3 text-sm font-normal">
            <Checkbox
              checked={agreed}
              disabled={undo.isPending}
              onCheckedChange={(on) => setAgreed(on === true)}
            />
            <span>Restore the originals and keep the copies.</span>
          </Label>
        </>
      )}
      {undo.isError && (
        <p role="alert" className="text-sm text-destructive wrap-anywhere">
          {axiosErrorMessage(undo.error)}
        </p>
      )}
    </ConfirmDialog>
  )
}
