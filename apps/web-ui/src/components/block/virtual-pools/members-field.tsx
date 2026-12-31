import { formatBytes } from '@cloudrive/shared/lib'
import {
  BusyLabel,
  Button,
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  FieldError,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@cloudrive/shared/ui'
import { IconCloud, IconPlus } from '@tabler/icons-react'
import { useStore } from '@tanstack/react-form'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { VirtualPool } from '@/lib/api/models/virtual-pools'

import { AccountIdentity } from '@/components/layout/account-identity'
import { newMember } from '@/lib/api/dtos/virtual-pools'
import { capacityQueries } from '@/lib/api/queries/manager-capacity'

import type { AccountOption, PoolForm } from './form'

import { poolSpace } from './capacity'
import { addButton, PoolInput, RowActions } from './form-parts'

export function MembersField({
  wsId,
  pool,
  form,
  accounts,
  loading,
  failed,
}: {
  wsId: string
  pool?: VirtualPool
  form: PoolForm
  accounts: AccountOption[]
  loading: boolean
  failed: boolean
}) {
  const capacity = useQuery(capacityQueries.overview(wsId))
  const selected = useStore(form.store, (state) => state.values.members)
  const space = poolSpace(selected, capacity.data?.accounts ?? [], pool)
  const freeLabel = (id: string) => {
    const bytes = space.free(id)
    return capacity.isPending
      ? 'Checking space…'
      : bytes == null
        ? 'Free space unknown'
        : formatBytes(bytes) + ' free'
  }
  return (
    <form.AppField
      name="members"
      mode="array"
      children={(field) => {
        const members = field.state.value
        const free = accounts.filter((a) => !members.some((m) => m.account_id === a.id))
        const remove = (index: number) => {
          // A rule may only point at an account in the pool.
          form.setFieldValue('rules', (rules) =>
            rules.filter((rule) => rule.account_id !== members[index].account_id)
          )
          field.removeValue(index)
        }
        const add = (
          <AddAccount
            freeLabel={freeLabel}
            space={space}
            accounts={free}
            add={(id) => field.pushValue(newMember(id))}
          />
        )
        return (
          <fieldset className="min-w-0 space-y-3 border-t pt-[18px]">
            <legend className="sr-only">Accounts</legend>
            <div>
              <h3 className="text-base font-extrabold">Accounts</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                The first account has priority. Reserve is space the pool never uses. Google Drive
                accounts always keep their own reserve free, 3 GB unless changed. Limit caps what
                this pool stores on the account. Set one where the provider does not report its
                capacity.
              </p>
            </div>
            {members.length > 0 && (
              <ol className="divide-y rounded-xl border">
                {members.map((member, i) => {
                  const account = accounts.find((a) => a.id === member.account_id)
                  const name = account?.name ?? 'Unavailable account'
                  return (
                    <li key={member.account_id} className="space-y-3 p-4">
                      <div className="flex items-center gap-3 max-sm:flex-wrap max-sm:justify-end">
                        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-[13px] font-extrabold text-[#006abf] tabular-nums dark:text-primary">
                          {i + 1}
                        </span>
                        <span className="min-w-0 flex-1 text-[14.5px] font-extrabold max-sm:basis-[calc(100%-3rem)]">
                          <AccountIdentity
                            wrap
                            name={name}
                            slug={account?.slug}
                            brand={account?.brand}
                            provider={account?.provider}
                          />
                          <span className="block text-[13px] font-semibold tabular-nums text-muted-foreground">
                            {freeLabel(member.account_id)}
                          </span>
                        </span>
                        <RowActions
                          name={name}
                          index={i}
                          count={members.length}
                          move={field.moveValue}
                          remove={remove}
                        />
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <form.AppField
                          name={`members[${i}].reserve_gb`}
                          children={() => (
                            <PoolInput
                              label="Reserve"
                              unit="GB"
                              optional
                              placeholder="Account default"
                            />
                          )}
                        />
                        <form.AppField
                          name={`members[${i}].limit_gb`}
                          children={() => (
                            <PoolInput label="Limit" unit="GB" optional placeholder="No limit" />
                          )}
                        />
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
            {selected.length > 0 && (
              <div
                role="status"
                className="space-y-1 rounded-xl bg-[#f1f7fe] p-4 text-sm dark:bg-blue-950"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-1">
                  <span className="font-extrabold">Estimated space available to pool</span>
                  <strong className="text-base font-extrabold tabular-nums">
                    {capacity.isPending
                      ? 'Checking…'
                      : space.total == null
                        ? 'Unknown'
                        : formatBytes(space.total)}
                  </strong>
                </div>
                <div className="text-muted-foreground">
                  After reserves, limits and pending uploads. Shared quotas count once.
                  {!capacity.isPending &&
                    space.unknown > 0 &&
                    ' Excluded ' + space.unknown + ' with unknown space.'}
                </div>
              </div>
            )}
            {loading ? (
              <BusyLabel>Loading accounts…</BusyLabel>
            ) : failed ? (
              <p role="alert" className="text-sm">
                Could not load the connected accounts. Close this dialog and try again.
              </p>
            ) : !free.length ? (
              <p className="text-sm text-muted-foreground">
                {accounts.length
                  ? 'Every connected account is in this pool.'
                  : 'Connect a storage account first.'}
              </p>
            ) : members.length ? (
              add
            ) : (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border p-4">
                <span className="grid size-[38px] shrink-0 place-items-center rounded-[10px] bg-primary/10 text-[#006abf] dark:text-primary">
                  <IconCloud className="size-[21px]" aria-hidden />
                </span>
                <p className="min-w-0 flex-1 basis-36 font-extrabold">No accounts added yet</p>
                {add}
              </div>
            )}
            {field.state.meta.errors.length > 0 && <FieldError errors={field.state.meta.errors} />}
          </fieldset>
        )
      }}
    />
  )
}

function AddAccount({
  accounts,
  add,
  space,
  freeLabel,
}: {
  space: ReturnType<typeof poolSpace>
  freeLabel: (id: string) => string
  accounts: AccountOption[]
  add: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    // Modal, so the list scrolls while the dialog around it locks scrolling.
    <Popover modal open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className={addButton}>
          <IconPlus /> Add account
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={12}
        className="w-96 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-xl p-0 font-nunito"
      >
        <Command
          label="Add account"
          filter={(_, search, keywords) =>
            keywords?.some((word) => word.toLowerCase().includes(search.trim().toLowerCase()))
              ? 1
              : 0
          }
        >
          <CommandInput placeholder="Search accounts…" />
          <CommandList className="max-h-[min(17rem,calc(var(--radix-popover-content-available-height)-3rem))] overscroll-contain p-1">
            <CommandEmpty>No matching accounts</CommandEmpty>
            {accounts.map((a) => (
              <CommandItem
                key={a.id}
                value={a.id}
                keywords={[a.name, a.provider ?? '']}
                className="min-h-[49px] flex-col items-start gap-0.5 cursor-pointer rounded-lg px-2 font-bold"
                onSelect={() => {
                  add(a.id)
                  setOpen(false)
                }}
              >
                <AccountIdentity
                  wrap
                  name={a.name}
                  slug={a.slug}
                  brand={a.brand}
                  provider={a.provider}
                />
                <span className="flex w-full flex-wrap justify-between gap-x-2 pl-5 text-[13px] font-semibold text-muted-foreground tabular-nums">
                  <span>{freeLabel(a.id)}</span>
                  <Projection bytes={space.withAccount(a.id)} partial={space.unknown > 0} />
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

function Projection({ bytes, partial }: { bytes: number | null; partial: boolean }) {
  if (bytes == null) return <span>Pool total unknown</span>
  return (
    <span className="font-bold text-foreground">
      {partial ? 'Known pool space' : 'Pool if added'} · {formatBytes(bytes)}
    </span>
  )
}
