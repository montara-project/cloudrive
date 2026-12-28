import { BusyLabel, Checkbox, Label, Switch } from '@cloudrive/shared/ui'
import { useId } from 'react'

import type { TransferJob } from '@/lib/api/dtos/transfer-center'

import { count } from './model'

/** Turning it on only checks the files again. Moving them needs its own consent. */
export function ForceMove({
  job,
  busy,
  checking,
  agreed,
  agree,
  change,
}: {
  job: TransferJob
  busy: boolean
  checking: boolean
  agreed: boolean
  agree: (on: boolean) => void
  change: (on: boolean) => void
}) {
  const id = useId()
  const on = !!job.force_move
  const eligible = job.force_eligible ?? 0
  // It stays visible while on, so it can always be turned off again.
  if (job.operation !== 'move' || job.origin !== 'manual' || (!on && !eligible)) return null
  const files = count(eligible, 'shared file')
  return (
    <section aria-label="Force Move" className="space-y-3 rounded-lg border p-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <Label htmlFor={id}>Force Move shared files</Label>
          <p id={`${id}-about`} className="text-xs text-muted-foreground wrap-anywhere">
            {job.source.name} owns {files} in this transfer.{' '}
            {on
              ? 'Turning this off checks the files again and leaves shared files in place.'
              : 'Turning this on checks the files again. Nothing moves until you approve.'}{' '}
            {job.conflicts > 0 && 'Your choices for name conflicts are reset. '}
            Force Move excludes shared folders and other people’s files. Changing this setting
            resets conflict choices. To move files inside a shared folder, select those files
            directly.
          </p>
          {checking && <BusyLabel>Starting a new check…</BusyLabel>}
        </div>
        <Switch
          id={id}
          aria-describedby={`${id}-about`}
          checked={on}
          disabled={busy || !job.plan}
          onCheckedChange={change}
        />
      </div>
      {on && (
        <Label className="flex items-start gap-3 border-t pt-3 text-sm font-normal">
          <Checkbox
            checked={agreed}
            disabled={busy || !job.plan}
            onCheckedChange={(value) => agree(value === true)}
          />
          <span>
            Move {files} even if others lose access and sharing links stop working. Sharing
            permissions do not transfer to {job.destination.name}.
          </span>
        </Label>
      )}
    </section>
  )
}
