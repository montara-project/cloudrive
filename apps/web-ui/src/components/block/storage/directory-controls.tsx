import type { ReactNode } from 'react'

import { SimpleAlertScrollableDialogForm } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import {
  Button,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuCheckboxItem,
} from '@cloudrive/shared/ui'
import { IconChevronDown, IconX, IconTrash, IconBookmark } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import z from 'zod'

import type { View, Preferences } from '@/lib/api/models/account-directory'
import type { Pool } from '@/lib/api/models/pools'

import { poolQueries, usePoolMutations } from '@/lib/api/queries/pools'

import type { Entry } from './directory-model'

import { canJoin } from '../pools/pool-model'

export const outline =
  'border-border shadow-none font-bold rounded-[10px] h-[38px] max-md:h-11 px-3'
export function Choice({
  title,
  icon,
  value,
  options,
  change,
  clearable = true,
}: {
  title: string
  icon: ReactNode
  value: string
  options: [string, string][]
  change: (v: string) => void
  clearable?: boolean
}) {
  const label = options.find(([id]) => id === value)?.[1]
  const active = value && clearable
  return (
    <div
      className={
        'flex items-center rounded-[10px] max-w-full ' +
        (active ? 'bg-primary/10 text-primary ring-1 ring-inset ring-primary/30' : '')
      }
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant={active ? 'ghost' : 'outline'}
            aria-label={title + (label ? ', ' + label : '')}
            className={outline + (active ? ' pr-1' : '') + ' min-w-0 max-w-full'}
          >
            {icon}
            <span className="truncate">{label || title}</span>
            {!active && <IconChevronDown className="size-3" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto max-w-72">
          {clearable && (
            <DropdownMenuItem onSelect={() => change('')}>
              Clear {title.toLowerCase()}
            </DropdownMenuItem>
          )}
          {options.map(([id, name]) => (
            <DropdownMenuCheckboxItem key={id} checked={value === id} onSelect={() => change(id)}>
              {name}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {active && (
        <button
          className="grid size-8 max-md:size-9 shrink-0 place-items-center rounded-lg cursor-pointer hover:bg-primary/10"
          aria-label={'Clear ' + title}
          onClick={() => change('')}
        >
          <IconX className="size-3.5" />
        </button>
      )}
    </div>
  )
}

export function SavedViews({
  disabled,
  views,
  apply,
  save,
  remove,
}: {
  disabled: boolean
  views: Preferences['views']
  apply: (view: View) => void
  save: () => void
  remove: (name: string) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          disabled={disabled}
          variant="ghost"
          className="ml-auto text-muted-foreground font-bold px-0"
        >
          <IconBookmark />
          Saved views
          <IconChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-w-72">
        <DropdownMenuItem onSelect={save}>Save current view</DropdownMenuItem>
        {views.length > 0 && <DropdownMenuSeparator />}
        {views.map(({ name, view }) => (
          <div key={name} className="flex">
            <DropdownMenuItem className="flex-1 wrap-anywhere" onSelect={() => apply(view)}>
              {name}
            </DropdownMenuItem>
            <DropdownMenuItem aria-label={'Remove ' + name} onSelect={() => remove(name)}>
              <IconTrash />
            </DropdownMenuItem>
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function NameDialog({
  busy,
  label,
  close,
  save,
}: {
  busy: boolean
  label: boolean
  close: () => void
  save: (name: string) => void
}) {
  const form = useAppForm({
    defaultValues: { name: '' },
    validators: { onSubmit: z.object({ name: z.string().trim().min(1, 'Enter a name').max(60) }) },
    onSubmit: ({ value }) => save(value.name.trim()),
  })
  return (
    <SimpleAlertScrollableDialogForm
      open
      onOpenChange={(open) => !open && close()}
      title={label ? 'Add label' : 'Save current view'}
      loading={busy}
      description="Synced across your devices for this workspace."
      confirmText={label ? 'Add label' : 'Save'}
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      <form.AppField
        name="name"
        children={(field) => (
          <field.TextField label={label ? 'Label' : 'View name'} maxLength={60} asterisk />
        )}
      />
    </SimpleAlertScrollableDialogForm>
  )
}

export function AssignPool({
  ws,
  id,
  selected,
  close,
  done,
}: {
  ws: string
  id: string
  selected: Entry[]
  close: () => void
  done: () => void
}) {
  const pool = useQuery(poolQueries.get(ws, id))
  if (!pool.data || pool.isError)
    return (
      <SimpleAlertScrollableDialogForm
        open
        onOpenChange={(open) => !open && close()}
        title="Assign to pool"
        disabled
        onSubmit={(e) => e.preventDefault()}
      >
        <p>{pool.isError ? 'Cannot access this pool.' : 'Checking membership…'}</p>
      </SimpleAlertScrollableDialogForm>
    )
  return <Membership pool={pool.data} ws={ws} selected={selected} close={close} done={done} />
}
function Membership({
  pool,
  ws,
  selected,
  close,
  done,
}: {
  pool: Pool
  ws: string
  selected: Entry[]
  close: () => void
  done: () => void
}) {
  const found = useQuery(poolQueries.discover(ws, pool.folder_id))
  const { update } = usePoolMutations(ws, pool.id)
  const existing = new Set(pool.members.map((m) => m.account_id))
  const eligible = new Set(found.data?.accounts.filter(canJoin).map((m) => m.account_id))
  const add = selected.filter((r) => eligible.has(r.a.id) && !existing.has(r.a.id))
  const disabled = found.isError || found.isFetching || !add.length || update.isPending
  const form = useAppForm({
    defaultValues: {},
    onSubmit: async () => {
      if (disabled) return
      try {
        await update.mutateAsync({
          member_account_ids: [
            ...pool.members.filter((m) => m.role === 'member').map((m) => m.account_id),
            ...add.map((r) => r.a.id),
          ],
        })
        toast.success('Accounts added to ' + pool.name)
        done()
      } catch (e) {
        toastAxiosError(e)
      }
    },
  })
  return (
    <SimpleAlertScrollableDialogForm
      open
      onOpenChange={(open) => !open && close()}
      title={'Assign to ' + pool.name}
      description="Only new accounts with edit access to this Google Drive folder can join."
      confirmText="Add accounts"
      loading={update.isPending}
      disabled={disabled}
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      {found.isError ? (
        'Could not check folder access.'
      ) : found.isFetching ? (
        'Checking folder access…'
      ) : (
        <>
          <p>
            {add.length} of {selected.length} selected accounts will be added.
          </p>
          <ul className="max-h-60 overflow-auto">
            {add.map((r) => (
              <li key={r.a.id}>
                {r.name} · {r.identity}
              </li>
            ))}
          </ul>
        </>
      )}
    </SimpleAlertScrollableDialogForm>
  )
}
