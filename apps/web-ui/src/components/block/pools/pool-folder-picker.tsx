import {
  BusyLabel,
  Button,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { IconFolder, IconFolderOpen } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'

import type { StorageAccount } from '@/lib/api/models/storage-account'

import { poolQueries } from '@/lib/api/queries/pools'

import { GoogleAccount } from '../drive/shared-controls'
import { Notice } from './pool-parts'

type AccountOption = { id: string; name: string; email?: string | null; space?: string }

export function PoolAccount({ name, email, space }: AccountOption) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
      <GoogleAccount />
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5">
        <strong className="truncate font-extrabold">{name}</strong>
        {email && name !== email && (
          <span className="text-[13px] text-muted-foreground truncate">{email}</span>
        )}
      </span>
      {space && (
        <span className="text-[13px] font-semibold text-muted-foreground max-w-[32%] whitespace-normal">
          {space}
        </span>
      )}
    </span>
  )
}

export function AccountSelect({
  label,
  options,
  value,
  change,
  disabled,
}: {
  label: string
  options: AccountOption[]
  value: string
  change: (id: string) => void
  disabled: boolean
}) {
  const selected = options.find((a) => a.id === value)
  return (
    <Select disabled={disabled} value={value} onValueChange={change}>
      <SelectTrigger
        aria-label={label}
        className="min-h-[46px] h-auto py-2 rounded-[10px] border-border shadow-none [&>span]:flex!"
      >
        {selected ? (
          <PoolAccount {...selected} />
        ) : (
          <SelectValue placeholder="Select the owner account" />
        )}
      </SelectTrigger>
      <SelectContent className="max-w-[90vw] max-h-64 w-[var(--radix-select-trigger-width)]">
        {options.map((a) => (
          <SelectItem key={a.id} value={a.id} textValue={a.name + ' ' + (a.email ?? '')}>
            <PoolAccount {...a} />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

type Props = {
  wsId: string
  accounts: StorageAccount[]
  account: StorageAccount
  setAccount: (id: string) => void
  disabled: boolean
  value: string
  pick: (folder: string) => void
}

export function PoolFolderPicker({
  wsId,
  accounts,
  account,
  setAccount,
  disabled,
  value,
  pick,
}: Props) {
  const folders = useInfiniteQuery(poolQueries.folders(wsId, account.id))
  const items = folders.data?.pages.flatMap((page) => page.data) ?? []
  return (
    <div className="space-y-3">
      <AccountSelect
        label="Browse shared folders in"
        options={accounts.map((a) => ({ id: a.id, name: a.display_name, email: a.account_email }))}
        value={account.id}
        disabled={disabled}
        change={setAccount}
      />
      <div className="max-h-[188px] overflow-y-auto rounded-xl border">
        <RadioGroup
          aria-label="Shared folders"
          disabled={disabled}
          value={value}
          onValueChange={pick}
          className="gap-0 divide-y"
        >
          {items.map((folder) => {
            const active = value === folder.folder_id
            const Icon = active ? IconFolderOpen : IconFolder
            return (
              <label
                htmlFor={'folder-' + folder.folder_id}
                key={folder.folder_id}
                className={
                  'flex items-center gap-3 min-h-[62px] cursor-pointer px-3.5 py-2 hover:bg-primary/5 ' +
                  (active ? 'bg-primary/[0.08] text-primary' : '')
                }
              >
                <RadioGroupItem
                  id={'folder-' + folder.folder_id}
                  size="sm"
                  value={folder.folder_id}
                />
                <Icon className={'size-5 shrink-0 ' + (active ? '' : 'text-muted-foreground')} />
                <span className="min-w-0 wrap-anywhere">
                  <strong className="block font-extrabold">{folder.name}</strong>
                  <span className="text-[13px] text-muted-foreground">
                    {folder.owned_by_me
                      ? 'Owned by ' + account.display_name
                      : 'Shared by ' +
                        (folder.owner?.email || folder.owner?.name || 'another account')}
                  </span>
                </span>
              </label>
            )
          })}
        </RadioGroup>
        {folders.isFetching ? (
          <BusyLabel>Loading folders…</BusyLabel>
        ) : folders.isError ? (
          <Notice
            error={folders.error}
            retry={() =>
              void (folders.isFetchNextPageError ? folders.fetchNextPage() : folders.refetch())
            }
          />
        ) : folders.hasNextPage ? (
          <Button type="button" variant="ghost" onClick={() => void folders.fetchNextPage()}>
            Load more
          </Button>
        ) : (
          !items.length && (
            <p className="p-3 text-muted-foreground">
              No shared folders found. Share a folder in Google Drive first.
            </p>
          )
        )}
      </div>
    </div>
  )
}
