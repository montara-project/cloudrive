import { Button, Input } from '@cloudrive/shared/ui'
import { IconCheck, IconChevronLeft, IconChevronRight, IconSearch } from '@tabler/icons-react'
import { useState } from 'react'

import googleDrive from '@/assets/googleDrive.svg'

import type { useGoogleAccounts } from './google-accounts'

import { countLabel } from './trash-display'
type Account = ReturnType<typeof useGoogleAccounts>['accounts'][number]
const logo = <img alt="" src={googleDrive} width="19" className="shrink-0" />
export function Search({
  label,
  onChange,
  value,
}: {
  label: string
  onChange: (v: string) => void
  value: string
}) {
  return (
    <div className="relative flex min-w-0 flex-1 items-center">
      <IconSearch size={17} className="absolute left-3 text-muted-foreground" />
      <Input
        type="search"
        aria-label={label}
        placeholder={label}
        className="h-10 rounded-[10px] pl-10 shadow-none border-border"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}

export function Accounts({
  accounts,
  names,
  active,
  choose,
}: {
  names: Map<string, string>
  accounts: Account[]
  active: string
  choose: (id: string) => void
}) {
  const [term, search] = useState('')
  const [page, setPage] = useState(0)
  const matches = accounts.filter(
    (a) =>
      !term.trim() ||
      [names.get(a.id), a.account_email].some((s) =>
        s?.toLowerCase().includes(term.toLowerCase().trim())
      )
  )
  const start = Math.min(page * 10, Math.max(0, Math.ceil(matches.length / 10) - 1) * 10)
  return (
    <aside className="flex min-w-0 flex-col rounded-2xl border @4xl:w-[27%] @4xl:max-w-[340px]">
      <div className="space-y-3 p-3.5">
        <h2 className="text-base font-extrabold">
          Google accounts{' '}
          <span className="ml-1 text-sm font-semibold text-muted-foreground">
            {accounts.length}
          </span>
        </h2>
        <Search
          label="Search name or email"
          value={term}
          onChange={(v) => {
            search(v)
            setPage(0)
          }}
        />
      </div>
      <div className="mb-auto max-h-36 space-y-1 overflow-auto px-2 pb-2 @4xl:max-h-none">
        {matches.slice(start, start + 10).map((a) => (
          <button
            key={a.id}
            aria-pressed={active === a.id}
            onClick={() => choose(a.id)}
            className="flex min-h-[60px] w-full items-center gap-3 rounded-xl px-3 text-left hover:bg-muted aria-pressed:bg-[#e7f3ff] aria-pressed:text-primary dark:aria-pressed:bg-blue-950"
          >
            {logo}
            <span className="min-w-0 flex-1">
              <strong className="block truncate">{names.get(a.id)}</strong>
              <span className="block truncate text-[13px] text-muted-foreground">
                {names.get(a.id) !== a.account_email && a.account_email}
              </span>
            </span>
            {active === a.id && <IconCheck size={17} />}
          </button>
        ))}
        {!matches.length && <p className="px-2">No matching accounts</p>}
      </div>
      {matches.length > 0 && (
        <div className="flex items-center gap-2 border-t p-3 text-[13px] text-muted-foreground">
          <span className="mr-auto">
            {start + 1}–{Math.min(start + 10, matches.length)} of{' '}
            {countLabel(matches.length, 'account')}
          </span>
          <Button
            variant="outline"
            className="size-8 rounded-lg border-border shadow-none"
            size="icon"
            aria-label="Previous accounts"
            disabled={!start}
            onClick={() => setPage(start / 10 - 1)}
          >
            <IconChevronLeft />
          </Button>
          <Button
            variant="outline"
            className="size-8 rounded-lg border-border shadow-none"
            size="icon"
            aria-label="Next accounts"
            disabled={start + 10 >= matches.length}
            onClick={() => setPage(start / 10 + 1)}
          >
            <IconChevronRight />
          </Button>
        </div>
      )}
    </aside>
  )
}
