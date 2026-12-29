import { formatBytes } from '@cloudrive/shared/lib'
import { Button, Checkbox } from '@cloudrive/shared/ui'
import {
  IconCheck,
  IconCircleCheck,
  IconExternalLink,
  IconFolderOpen,
  IconPencil,
} from '@tabler/icons-react'
import { useState } from 'react'

import type { PoolCandidate, PoolDiscovery } from '@/lib/api/models/pools'

import { Search } from '../drive/shared-controls'
import { PoolAccount } from './pool-folder-picker'
import { accountLabel, canJoin, poolDriveUrl, memberStatus } from './pool-model'

const space = (a: PoolCandidate) =>
  a.free_bytes === null ? 'Limit not reported' : `${formatBytes(a.free_bytes)} free`

export const memberOption = (a: PoolCandidate) => ({
  value: a.account_id,
  label: accountLabel(a),
  description: space(a),
})

export const option = (a: PoolCandidate) => ({
  id: a.account_id,
  name: a.display_name,
  email: a.email,
  space: space(a),
})

export function Members({
  accounts,
  selected,
  change,
  disabled,
}: {
  accounts: PoolCandidate[]
  selected: string[]
  change: (ids: string[]) => void
  disabled: boolean
}) {
  const [query, setQuery] = useState('')
  const members = accounts.filter(canJoin)
  const matches = members.filter((a) =>
    accountLabel(a).toLowerCase().includes(query.trim().toLowerCase())
  )
  const others = accounts.filter((a) => !a.eligible_owner && !canJoin(a))
  const full = selected.length >= 49
  return (
    <fieldset className="min-w-0 space-y-2" disabled={disabled}>
      <legend className="sr-only">Accounts to add</legend>
      <div className="flex flex-wrap items-center gap-2.5">
        <strong className="font-extrabold">Accounts to add</strong>
        <span className="font-bold text-[13px] text-primary">{selected.length} selected</span>
        <Search
          className="sm:ml-auto sm:w-[218px] max-sm:w-full sm:[&_input]:h-[34px]"
          label="Find an account"
          value={query}
          change={setQuery}
        />
      </div>
      {matches.length ? (
        <div className="max-h-[149px] divide-y overflow-y-auto rounded-xl border">
          {matches.map((a) => {
            const id = a.account_id
            const checked = selected.includes(id)
            return (
              <label
                htmlFor={'member-' + id}
                key={id}
                className={
                  'flex items-center cursor-pointer gap-2.5 px-3 min-h-[49px] py-1.5 hover:bg-primary/[0.08] ' +
                  (checked ? 'bg-primary/[0.05]' : '')
                }
              >
                <Checkbox
                  size="sm"
                  className="rounded-[4px]"
                  id={'member-' + id}
                  checked={checked}
                  disabled={disabled || (!checked && full)}
                  onCheckedChange={(v) =>
                    change(v ? [...selected, id] : selected.filter((i) => i !== id))
                  }
                />
                <PoolAccount {...option(a)} />
              </label>
            )
          })}
        </div>
      ) : (
        <p className="text-muted-foreground">
          {members.length
            ? 'No accounts match this search.'
            : 'No other connected account can edit this folder yet.'}
        </p>
      )}
      {full && <p role="status">You can add up to 49 accounts besides the owner.</p>}
      {!!others.length && (
        <details className="text-[13px] text-muted-foreground">
          <summary className="cursor-pointer font-semibold">
            {others.length} {others.length === 1 ? 'account' : 'accounts'} can’t be added
          </summary>
          <ul className="mt-1 space-y-1">
            {others.map((a) => (
              <li key={a.account_id}>
                {accountLabel(a)} ·{' '}
                {a.duplicate_of
                  ? 'Same Google account as another one here'
                  : a.status === 'ok'
                    ? 'Not eligible'
                    : memberStatus[a.status]}
              </li>
            ))}
          </ul>
        </details>
      )}
    </fieldset>
  )
}

export function PoolSteps({ configure }: { configure: boolean }) {
  return (
    <div
      className={
        'flex items-center gap-2.5 sm:py-1 font-extrabold max-sm:text-xs max-[365px]:gap-1 ' +
        (configure ? 'text-emerald-700 dark:text-emerald-300' : 'text-primary')
      }
    >
      <span
        className={
          'grid size-6 shrink-0 place-items-center rounded-full text-[13px] ' +
          (configure ? 'bg-emerald-500/10' : 'bg-[#0078d4] text-white')
        }
      >
        {configure ? <IconCheck className="size-4" /> : 1}
      </span>
      Choose folder
      <span className={'h-0.5 flex-1 ' + (configure ? 'bg-primary/30' : 'bg-border')} />
      <span
        className={
          'flex items-center gap-2.5 ' + (configure ? 'text-primary' : 'text-muted-foreground')
        }
      >
        <span
          className={
            'grid size-6 shrink-0 place-items-center rounded-full text-[13px] ' +
            (configure ? 'bg-[#0078d4] text-white' : 'bg-muted')
          }
        >
          2
        </span>
        Configure pool
      </span>
    </div>
  )
}

export function FolderSummary({
  found,
  configure,
  busy,
  back,
}: {
  found: PoolDiscovery
  configure: boolean
  busy: boolean
  back: () => void
}) {
  const owner = found.accounts.find((a) => a.owned_by_me)
  const shared = found.accounts.find(
    (a) => !a.owned_by_me && (a.eligible_member || a.status === 'read_only')
  )
  return (
    <>
      {' '}
      <div
        className={
          'flex flex-wrap items-center gap-3 rounded-xl border px-3.5 min-h-[68px] py-2.5 ' +
          (configure ? 'bg-primary/[0.05] border-primary/15' : 'bg-card')
        }
      >
        <IconFolderOpen className="size-6 text-primary" />
        <div className="flex-auto min-w-0">
          <strong className="block text-[15px] font-extrabold">
            {found.folder_name || found.folder_id}
          </strong>
          {configure ? (
            <span className="flex items-center gap-1 text-[13px] font-bold text-emerald-700 dark:text-emerald-300">
              <IconCircleCheck className="size-3.5" />
              Folder access verified
            </span>
          ) : (
            shared && (
              <span className="text-[13px] text-muted-foreground">
                Shared with {shared.display_name}
              </span>
            )
          )}
        </div>
        {configure ? (
          <Button
            type="button"
            variant="ghost"
            className="font-extrabold text-primary px-0"
            disabled={busy}
            onClick={back}
          >
            <IconPencil />
            Change folder
          </Button>
        ) : (
          <a
            className="flex items-center gap-1 font-extrabold text-primary hover:underline"
            href={poolDriveUrl(found.folder_id)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <IconExternalLink className="size-4" />
            Open in Drive
          </a>
        )}
      </div>
      {!configure && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950 text-amber-900 dark:text-amber-200 p-4 space-y-1"
        >
          <h3 className="font-extrabold text-base">
            {shared && !owner
              ? 'The folder owner isn’t connected'
              : 'Couldn’t verify the folder owner'}
          </h3>
          <p>
            {owner
              ? 'The owner needs a folder in My Drive with permission to view and add files.'
              : shared
                ? 'Editor access alone isn’t enough to create a pool.'
                : 'Check the folder link and account permissions.'}{' '}
            Connect the Google account that owns this folder, or choose a folder owned by a
            connected account.
          </p>
        </div>
      )}
    </>
  )
}
