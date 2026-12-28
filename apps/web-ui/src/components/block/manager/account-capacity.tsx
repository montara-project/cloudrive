import { formatBytes } from '@cloudrive/shared/lib'
import { Badge, Button, LoadingRows, Progress } from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { CapacityAccount } from '@/lib/api/dtos/manager-capacity'

import { AccountIdentity } from '@/components/layout/account-identity'
import { capacityQueries } from '@/lib/api/queries/manager-capacity'

import {
  failures,
  forecastText,
  levels,
  quotaNote,
  reserveNote,
  uploadBlock,
} from './overview-model'
import { day, Failure, when } from './parts'
import TrendChart from './trend-chart'

const bars = {
  ok: undefined,
  warning: 'bg-warning',
  critical: 'bg-destructive',
  unknown: undefined,
}

export default function AccountCapacity({
  wsId,
  account,
  all,
}: {
  wsId: string
  account: CapacityAccount
  all: CapacityAccount[]
}) {
  const [open, setOpen] = useState(false)
  const name = account.name || account.email || 'Account'
  const level = levels[account.level]
  const block = uploadBlock(account)
  const notes = [
    account.reserve_bytes > 0 &&
      `Reserve setting: keep ${formatBytes(account.reserve_bytes)} free. This is a limit, not space in use.`,
    reserveNote(account),
    quotaNote(account, all),
  ].filter((text): text is string => !!text)
  const parts = Object.entries({
    'Files in Drive':
      account.drive_bytes === null
        ? null
        : Math.max(0, account.drive_bytes - (account.trash_bytes ?? 0)),
    Trash: account.trash_bytes,
    'Gmail and Photos': account.other_bytes,
    'Uploads in progress': account.pending_bytes || null,
  }).filter((entry): entry is [string, number] => entry[1] !== null)
  return (
    <li className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-48 font-medium">
          <AccountIdentity wrap name={name} slug={account.provider} />
        </div>
        <Badge size="md" appearance="light" variant={level.variant}>
          {level.label}
        </Badge>
        {block && (
          <Badge size="md" appearance="light" variant="destructive">
            Uploads blocked
          </Badge>
        )}
        <Button
          type="button"
          variant="outline"
          aria-expanded={open}
          aria-label={`${open ? 'Hide' : 'Show'} trend for ${name}`}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Hide trend' : 'Trend'}
        </Button>
      </div>
      {account.used_percent !== null && (
        <Progress
          aria-label={`Storage used by ${name}`}
          value={Math.min(100, account.used_percent)}
          indicatorClassName={bars[account.level]}
        />
      )}
      <p className="tabular-nums">
        {account.used_bytes === null
          ? 'Not measured yet'
          : account.total_bytes === null
            ? `${formatBytes(account.used_bytes)}${account.partial ? ' or more' : ''} used`
            : `${formatBytes(account.used_bytes)} of ${formatBytes(account.total_bytes)} used`}
        {account.available_bytes !== null && (
          <span className="text-muted-foreground">
            {' '}
            · {formatBytes(account.available_bytes)} available for uploads
          </span>
        )}
      </p>
      {block && <p className="font-medium">{block}</p>}
      {parts.length > 0 && (
        <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
          {parts.map(([label, value]) => (
            <div key={label} className="flex gap-1">
              <dt>{label}</dt>
              <dd className="tabular-nums text-foreground">{formatBytes(value)}</dd>
            </div>
          ))}
        </dl>
      )}
      {!!account.over_target_bytes && account.level !== 'ok' && (
        <p>
          Free up {formatBytes(account.over_target_bytes)} to get back to {account.target_percent}%.
        </p>
      )}
      {notes.map((note) => (
        <p key={note} className="text-xs text-muted-foreground wrap-anywhere">
          {note}
        </p>
      ))}
      {account.failure && <p role="alert">{failures[account.failure]}</p>}
      <p className="text-xs text-muted-foreground">
        {account.measured_at ? `Measured ${when(account.measured_at)}` : 'No measurement yet'}
      </p>
      {open && <History wsId={wsId} id={account.account_id} name={name} />}
    </li>
  )
}

function History({ wsId, id, name }: { wsId: string; id: string; name: string }) {
  const [days, setDays] = useState(30)
  const query = useQuery(capacityQueries.history(wsId, id, days))
  return (
    <div className="space-y-3 border-t pt-3">
      <div role="group" aria-label="Time range" className="flex gap-1">
        {[7, 30, 90].map((value) => (
          <Button
            key={value}
            type="button"
            variant={days === value ? 'secondary' : 'ghost'}
            aria-pressed={days === value}
            onClick={() => setDays(value)}
          >
            {value} days
          </Button>
        ))}
      </div>
      {query.isPending ? (
        <LoadingRows label="Loading history…" count={3} />
      ) : query.isError ? (
        <Failure error={query.error} retry={() => void query.refetch()} />
      ) : (
        <>
          <TrendChart key={days} samples={query.data.samples} name={name} />
          <p>{forecastText(query.data.forecast, day)}</p>
        </>
      )}
    </div>
  )
}
