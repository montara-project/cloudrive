import {
  Button,
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@cloudrive/shared/ui'
import { IconCheck, IconChevronDown, IconUsers } from '@tabler/icons-react'
import { useId, useState } from 'react'

import { accountName } from '@/components/layout/account-name'

import { ProviderLogo as AccountIcon } from './manager-account'

type Account = {
  account_id: string
  account_name: string
  email?: string
  provider_slug?: string
}

export function AccountPicker({
  accounts,
  label,
  value,
  onChange,
  allowAll,
  disabled,
  stacked,
}: {
  accounts: Account[]
  label: string
  value: string
  onChange: (id: string) => void
  allowAll?: boolean
  disabled?: boolean
  stacked?: boolean
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const options = accounts.map((account) => {
    const slug = account.provider_slug ?? 'google_drive'
    const email = accountName(account.email, undefined, slug)
    const name = accountName(account.account_name, email, slug)
    return { id: account.account_id, slug, name, email }
  })
  if (allowAll) options.unshift({ id: '', name: 'All accounts', slug: '', email: '' })
  const active = options.find((item) => item.id === value)
  return (
    <div
      className={
        stacked ? 'flex min-w-0 flex-col gap-2.5' : 'flex min-w-0 max-w-full items-center gap-3'
      }
    >
      <label
        htmlFor={id}
        className={
          stacked
            ? 'text-sm font-extrabold text-foreground'
            : allowAll
              ? 'sr-only'
              : 'shrink-0 font-semibold text-muted-foreground max-sm:sr-only'
        }
      >
        {label}
      </label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            disabled={disabled}
            className={
              stacked
                ? 'h-11 w-full min-w-0 justify-start gap-2.5 rounded-[10px] border-[#cfddea] px-[13px] text-[14.5px] font-bold shadow-none dark:border-border'
                : 'h-10 w-auto min-w-0 max-w-56 justify-start gap-2 rounded-xl border-border px-3 font-bold shadow-none'
            }
          >
            {active?.slug ? (
              <AccountIcon slug={active.slug} />
            ) : (
              <IconUsers className="size-4 text-muted-foreground" />
            )}
            <span className="min-w-0 truncate" title={active?.email || active?.name}>
              {active?.name || 'Select an account'}
            </span>
            <IconChevronDown className="ml-auto size-4 shrink-0 text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          collisionPadding={12}
          className="w-72 max-w-[calc(100vw-1.5rem)] overflow-hidden p-0"
        >
          <Command
            label={label}
            filter={(_, search, keywords) =>
              keywords?.some((word) => word.toLowerCase().includes(search.trim().toLowerCase()))
                ? 1
                : 0
            }
          >
            <CommandInput placeholder="Search accounts…" />
            <CommandList className="max-h-[min(17rem,calc(var(--radix-popover-content-available-height)-3rem))] overscroll-contain p-1">
              <CommandEmpty>No matching accounts</CommandEmpty>
              {options.map((item) => (
                <CommandItem
                  key={item.id}
                  value={item.id || 'all'}
                  keywords={[item.name, item.email ?? '']}
                  onSelect={() => {
                    onChange(item.id)
                    setOpen(false)
                  }}
                  className="min-h-10 cursor-pointer rounded-lg px-2"
                >
                  {item.slug ? <AccountIcon slug={item.slug} /> : <IconUsers />}
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    {item.name}
                    {item.email && !item.name.includes(item.email) && (
                      <span className="block text-xs text-muted-foreground">{item.email}</span>
                    )}
                  </span>
                  {item.id === value && (
                    <IconCheck aria-label="Selected" className="shrink-0 text-primary" />
                  )}
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  )
}
