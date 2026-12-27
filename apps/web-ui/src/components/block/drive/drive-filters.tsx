import {
  Button,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  Popover,
  PopoverTrigger,
  PopoverContent,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@cloudrive/shared/ui'
import {
  IconChevronDown,
  IconFilter,
  IconLayersIntersect,
  IconArrowsSort,
  IconCheck,
} from '@tabler/icons-react'
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs'
import { useState } from 'react'

import { AccountIdentity } from '@/components/layout/account-identity'
import { providerTitle } from '@/components/layout/account-name'

import type { useDriveActions } from './drive-actions'
import type { SortOrder, SortField } from './drive-display'

import { labels, modes } from './drive-group'
import { Search704 } from './tools704-search'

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
    folderId: str,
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
  options: Map<string, React.ReactNode>
  value: string
  change: (v: string) => void
}) {
  const selected = new Set(value.split(',').filter(Boolean))
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="w-full justify-between">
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
  sort,
  changeSort,
  readable,
  filters,
}: {
  sort: SortOrder
  changeSort: (field: SortField) => void
  readable: ReturnType<typeof useDriveActions>['readable']
  filters: ReturnType<typeof useDriveFilters>
}) {
  const [state, set] = filters
  const google = readable.filter((t) => t.kind === 'google')
  const [advanced, setAdvanced] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const active =
    (!state.account && !!(state.accounts || state.providers)) ||
    state.type !== 'all' ||
    state.time !== 'all'
  return (
    <>
      <Popover open={filterOpen} onOpenChange={setFilterOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Filters"
            title="Filters"
            className={
              active ? 'bg-primary/10 text-primary max-lg:px-1' : 'max-lg:size-[32px] max-lg:p-0'
            }
          >
            <IconFilter />
            <span className="hidden lg:inline">Filters</span>
            {active && <span className="size-1.5 rounded-full bg-primary" />}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="grid max-h-[var(--radix-popover-content-available-height)] w-64 max-w-[95vw] gap-2 overflow-auto"
        >
          <div className="flex items-center justify-between text-sm font-medium">
            Filters
            <Button
              size="sm"
              variant="ghost"
              disabled={!active}
              onClick={() => void set({ type: null, time: null, accounts: null, providers: null })}
            >
              Reset
            </Button>
          </div>
          {google.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setFilterOpen(false)
                setAdvanced(true)
              }}
            >
              Advanced Google Drive search
            </Button>
          )}
          {!state.account && <SourceFilters readable={readable} filters={filters} />}
          {(['type', 'time'] as const).map((key) => (
            <Select key={key} value={state[key]} onValueChange={(v) => void set({ [key]: v })}>
              <SelectTrigger
                aria-label={key === 'type' ? 'File type' : 'Modified'}
                className="w-full"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries({ type: types, time: times, group: groups }[key]).map(
                  ([v, label]) => (
                    <SelectItem value={v} key={v}>
                      {label}
                    </SelectItem>
                  )
                )}
              </SelectContent>
            </Select>
          ))}
        </PopoverContent>
      </Popover>
      {advanced && (
        <Search704
          accounts={google}
          initial={state.account}
          term={state.q}
          close={() => setAdvanced(false)}
        />
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            variant="ghost"
            className="max-lg:size-[32px] max-lg:p-0"
            aria-label="Sort by"
            title="Sort by"
          >
            <IconArrowsSort />
            <span className="hidden lg:inline">Sort</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {(['name', 'size', 'modified'] as const).map((field) => (
            <DropdownMenuItem key={field} onSelect={() => changeSort(field)} className="capitalize">
              {field}
              {field === sort.field && (sort.direction === 'asc' ? ' ↑' : ' ↓')}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            variant="ghost"
            className="max-lg:size-[32px] max-lg:p-0 data-[active=true]:text-primary"
            data-active={state.group !== 'none'}
            aria-label="Group by"
            title="Group by"
          >
            <IconLayersIntersect />
            <span className="hidden lg:inline">Group</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {modes.map((group) => (
            <DropdownMenuItem key={group} onSelect={() => void set({ group })}>
              {groups[group]}
              {state.group === group && <IconCheck className="ml-auto" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

export function SourceFilters({
  readable,
  filters,
}: {
  readable: ReturnType<typeof useDriveActions>['readable']
  filters: ReturnType<typeof useDriveFilters>
}) {
  const [state, set] = filters
  return (
    <>
      <Multi
        label="accounts"
        options={
          new Map(
            readable.map((t) => [
              t.id,
              <AccountIdentity
                key={t.id}
                name={t.name}
                slug={t.slug}
                brand={t.brand}
                provider={t.provider}
              />,
            ])
          )
        }
        value={state.accounts}
        change={(accounts) => void set({ accounts })}
      />
      <Multi
        label="providers"
        options={new Map(readable.map((t) => [t.slug, t.provider || providerTitle(t.slug)]))}
        value={state.providers}
        change={(providers) => void set({ providers })}
      />
    </>
  )
}
