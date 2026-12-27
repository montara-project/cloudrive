import {
  Button,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  Input,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@cloudrive/shared/ui'
import { IconChevronDown, IconSearch } from '@tabler/icons-react'
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs'

import type { useDriveActions } from './drive-actions'

import { labels, modes } from './drive-group'

const types = { all: 'All types', ...labels }
const times = {
  all: 'All time',
  today: 'Last 24 hours',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
}
const groups = {
  none: 'None',
  account: 'Account',
  provider: 'Provider',
  type: 'Type',
  date: 'Date',
}
const str = parseAsString.withDefault('')
export function useDriveFilters() {
  return useQueryStates({
    account: str,
    prefix: str,
    accounts: str,
    providers: str,
    q: str,
    group: parseAsStringLiteral(modes).withDefault('none'),
    type: parseAsStringLiteral(Object.keys(types) as (keyof typeof types)[]).withDefault('all'),
    time: parseAsStringLiteral(Object.keys(times) as (keyof typeof times)[]).withDefault('all'),
  })
}

// Only an unfiltered account or folder is an implicit write destination.
export function writeAccount({ account, q, type, time }: ReturnType<typeof useDriveFilters>[0]) {
  return q.trim() || type !== 'all' || time !== 'all' ? '' : account
}

function Multi({
  label,
  options,
  value,
  change,
}: {
  label: string
  options: Map<string, string>
  value: string
  change: (v: string) => void
}) {
  const selected = new Set(value.split(',').filter(Boolean))
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="rounded-full">
          {selected.size ? label + ' (' + selected.size + ')' : 'All ' + label}
          <IconChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-72 max-w-[85vw] overflow-auto">
        <DropdownMenuItem onSelect={() => change('')}>All {label}</DropdownMenuItem>
        {[...options].map(([id, name]) => (
          <DropdownMenuCheckboxItem
            key={id}
            checked={selected.has(id)}
            onSelect={(event) => event.preventDefault()}
            onCheckedChange={(checked) => {
              if (checked) selected.add(id)
              else selected.delete(id)
              change([...selected].sort().join(','))
            }}
          >
            <span className="truncate">{name}</span>
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function DriveFilters({
  readable,
  filters,
}: {
  readable: ReturnType<typeof useDriveActions>['readable']
  filters: ReturnType<typeof useDriveFilters>
}) {
  const [state, set] = filters
  return (
    <div className="flex flex-wrap items-center gap-2">
      {!state.account && (
        <>
          <Multi
            label="accounts"
            options={new Map(readable.map((t) => [t.id, t.name]))}
            value={state.accounts}
            change={(accounts) => void set({ accounts })}
          />
          <Multi
            label="providers"
            options={new Map(readable.map((t) => [t.slug, t.slug]))}
            value={state.providers}
            change={(providers) => void set({ providers })}
          />
        </>
      )}
      {(['type', 'time', 'group'] as const).map((key) => (
        <Select key={key} value={state[key]} onValueChange={(v) => void set({ [key]: v })}>
          <SelectTrigger
            aria-label={key === 'group' ? 'Group by' : key}
            className="w-fit rounded-full"
          >
            {key === 'group' && 'Group by '}
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries({ type: types, time: times, group: groups }[key]).map(([v, label]) => (
              <SelectItem value={v} key={v}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ))}
      <div className="relative w-full sm:ml-auto sm:w-64">
        <IconSearch className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
        <Input
          type="search"
          className="rounded-full pl-9"
          aria-label="Search files"
          placeholder={state.account ? 'Search entire account' : 'Search files'}
          value={state.q}
          onChange={(e) => void set({ q: e.target.value })}
        />
      </div>
    </div>
  )
}
