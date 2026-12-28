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
import { IconArrowDown, IconArrowUp, IconPlus, IconX } from '@tabler/icons-react'
import { useState } from 'react'

import { AccountIdentity } from '@/components/layout/account-identity'
import { newMember } from '@/lib/api/dtos/virtual-pools'

import type { AccountOption, PoolForm } from './form'

const action = 'size-7 pointer-coarse:size-11'

export function MembersField({
  form,
  accounts,
  loading,
  failed,
}: {
  form: PoolForm
  accounts: AccountOption[]
  loading: boolean
  failed: boolean
}) {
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
        return (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Accounts, first one has priority</legend>
            <p className="text-xs text-muted-foreground">
              Reserve is space the pool never uses. Google Drive accounts always keep their own
              reserve free, 3 GB unless changed. Limit caps what this pool stores on the account.
              Set one where the provider does not report its capacity.
            </p>
            {members.length > 0 && (
              <ol className="divide-y rounded-lg border">
                {members.map((member, i) => {
                  const account = accounts.find((a) => a.id === member.account_id)
                  const name = account?.name ?? 'Unavailable account'
                  return (
                    <li key={member.account_id} className="space-y-2 p-3">
                      <div className="flex items-center gap-1">
                        <span className="w-5 shrink-0 text-xs text-muted-foreground tabular-nums">
                          {i + 1}
                        </span>
                        <span className="min-w-0 flex-1 text-sm font-medium">
                          <AccountIdentity
                            wrap
                            name={name}
                            slug={account?.slug}
                            brand={account?.brand}
                            provider={account?.provider}
                          />
                        </span>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className={action}
                          title="Move up"
                          aria-label={`Move ${name} up`}
                          disabled={i === 0}
                          onClick={() => field.moveValue(i, i - 1)}
                        >
                          <IconArrowUp />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className={action}
                          title="Move down"
                          aria-label={`Move ${name} down`}
                          disabled={i === members.length - 1}
                          onClick={() => field.moveValue(i, i + 1)}
                        >
                          <IconArrowDown />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className={action}
                          title="Remove from pool"
                          aria-label={`Remove ${name}`}
                          onClick={() => remove(i)}
                        >
                          <IconX />
                        </Button>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <form.AppField
                          name={`members[${i}].reserve_gb`}
                          children={(size) => (
                            <size.NumberField
                              label="Reserve (GB)"
                              placeholder="Account default"
                              allowNegative={false}
                            />
                          )}
                        />
                        <form.AppField
                          name={`members[${i}].limit_gb`}
                          children={(size) => (
                            <size.NumberField
                              label="Limit (GB)"
                              placeholder="No limit"
                              allowNegative={false}
                            />
                          )}
                        />
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
            {loading ? (
              <BusyLabel>Loading accounts…</BusyLabel>
            ) : failed ? (
              <p role="alert" className="text-sm">
                Could not load the connected accounts. Close this dialog and try again.
              </p>
            ) : free.length ? (
              <AddAccount accounts={free} add={(id) => field.pushValue(newMember(id))} />
            ) : (
              <p className="text-xs text-muted-foreground">
                {accounts.length
                  ? 'Every connected account is in this pool.'
                  : 'Connect a storage account first.'}
              </p>
            )}
            {field.state.meta.errors.length > 0 && <FieldError errors={field.state.meta.errors} />}
          </fieldset>
        )
      }}
    />
  )
}

function AddAccount({ accounts, add }: { accounts: AccountOption[]; add: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    // Modal, so the list scrolls while the dialog around it locks scrolling.
    <Popover modal open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          <IconPlus /> Add account
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={12}
        className="w-80 max-w-[calc(100vw-1.5rem)] overflow-hidden p-0"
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
                className="min-h-10 cursor-pointer rounded-lg px-2"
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
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
