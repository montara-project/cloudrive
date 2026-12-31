import { cn } from '@cloudrive/shared/lib'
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
  Input,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@cloudrive/shared/ui'
import {
  IconChevronDown,
  IconAdjustmentsHorizontal,
  IconCloud,
  IconServer,
  IconSortAscending,
  IconSearch,
  IconFilter2,
  IconSortDescending,
  IconCheck,
} from '@tabler/icons-react'
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs'
import { useState } from 'react'

import { AccountIdentity } from '@/components/layout/account-identity'
import { providerTitle } from '@/components/layout/account-name'

import type { useDriveActions } from './drive-actions'
import type { SortOrder, SortField } from './drive-display'

import { labelStyle } from '../storage/connection-dialog-field'
import { inputStyle } from '../storage/connection-fields'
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

// Panel/list look shared by the Filters panel lists and the toolbar menus.
const triggerStyle =
  'h-[38px] px-3 font-bold max-md:h-11 data-[state=open]:border-primary data-[state=open]:ring-1 data-[state=open]:ring-primary dark:data-[state=open]:border-primary'
const menuStyle = 'dashboard-menu filters-menu p-1.5'
const menuRowStyle = 'min-h-[38px] rounded-lg text-[14.5px] font-bold'
const checkedRowStyle =
  'data-[state=checked]:bg-primary/10 data-[state=checked]:text-primary data-[state=checked]:focus:bg-primary/20'
const selectedRowStyle = 'bg-primary/10 text-primary focus:bg-primary/20 focus:text-primary'

function Multi({
  label,
  options,
  value,
  change,
  names,
  compact = false,
  inline = false,
}: {
  compact?: boolean
  inline?: boolean
  label: string
  options: Map<string, React.ReactNode>
  names?: Map<string, string>
  value: string
  change: (v: string) => void
}) {
  const [query, search] = useState('')
  const selected = new Set(value.split(',').filter(Boolean))
  const panel = !compact && !inline
  return (
    <DropdownMenu onOpenChange={() => search('')}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          data-active={inline && selected.size > 0}
          className={
            compact
              ? 'max-sm:size-11 max-sm:p-0'
              : inline
                ? 'h-[38px] min-w-0 justify-between rounded-[10px] @max-[22rem]:gap-1 @max-[22rem]:px-2 @max-[22rem]:text-[13px] @max-[20rem]:[&>svg:first-child]:hidden border-border px-3 font-bold shadow-none data-[active=true]:border-primary/40 data-[active=true]:bg-primary/10 data-[active=true]:text-primary @min-[46rem]:max-w-60 max-md:h-11'
                : cn(
                    inputStyle,
                    triggerStyle,
                    'w-full justify-between [&[data-state=open]>svg]:rotate-180',
                    selected.size > 0 &&
                      'border-primary/40 bg-primary/10 text-primary dark:border-primary/40'
                  )
          }
        >
          {inline && options.has(value) ? (
            options.get(value)
          ) : (
            <>
              {(compact || inline) && (names ? <IconCloud /> : <IconServer />)}
              <span className={compact ? 'max-sm:sr-only' : 'truncate'}>
                {selected.size ? label + ' (' + selected.size + ')' : 'All ' + label}
              </span>
            </>
          )}
          <IconChevronDown className={compact ? 'max-sm:hidden' : ''} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className={
          panel
            ? cn(
                menuStyle,
                'max-w-[calc(100vw-1rem)] min-w-[var(--radix-dropdown-menu-trigger-width)]'
              )
            : compact
              ? cn(menuStyle, 'max-h-72 max-w-[85vw]')
              : 'max-h-72 max-w-[85vw] overflow-auto'
        }
      >
        {names && options.size > 8 && (
          <Input
            type="search"
            aria-label="Search accounts"
            placeholder="Search accounts"
            value={query}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key.length === 1) e.stopPropagation()
            }}
          />
        )}
        <DropdownMenuItem
          className={panel || compact ? cn(menuRowStyle, 'px-[13px]') : undefined}
          onSelect={() => change('')}
        >
          All {label}
        </DropdownMenuItem>
        {[...options]
          .filter(([id]) => !query || names?.get(id)?.toLowerCase().includes(query.toLowerCase()))
          .map(([id, name]) => (
            <DropdownMenuCheckboxItem
              className={panel || compact ? cn(menuRowStyle, checkedRowStyle) : undefined}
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
  browse = false,
  sort,
  changeSort,
  readable,
  filters,
}: {
  browse?: boolean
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
      {browse && (
        <>
          <div className="relative flex min-w-0 grow basis-full items-center @min-[52rem]/toolbar:basis-40 @min-[52rem]/toolbar:max-w-[335px]">
            <IconSearch className="absolute left-3 size-4 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Search files"
              placeholder="Search all files and folders"
              className="h-[38px] rounded-[10px] border-border pl-10 text-base shadow-none md:text-sm max-md:h-11"
              value={state.q}
              onChange={(e) => void set({ q: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Escape') void set({ q: null })
              }}
            />
          </div>
          {!state.account && <AccountFilter readable={readable} filters={filters} compact />}
        </>
      )}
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
            <IconAdjustmentsHorizontal />
            <span className="hidden lg:inline">Filters</span>
            {active && <span className="size-1.5 rounded-full bg-primary" />}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="dashboard-menu filters-menu grid max-h-[var(--radix-popover-content-available-height)] w-[298px] max-w-[calc(100vw-1rem)] grid-cols-[minmax(0,1fr)] gap-2 overflow-y-auto p-3"
        >
          <div className={cn('flex items-center justify-between', labelStyle)}>
            Filters
            <Button
              size="sm"
              variant="ghost"
              className="h-[38px] max-md:h-11 rounded-[10px] px-3 text-[14.5px] font-bold"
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
              className={cn(inputStyle, 'h-[38px] w-full min-w-0 px-3 font-bold max-md:h-11')}
              onClick={() => {
                setFilterOpen(false)
                setAdvanced(true)
              }}
            >
              Advanced Google Drive search
            </Button>
          )}
          {!state.account && (
            <SourceFilters readable={readable} filters={filters} providersOnly={browse} />
          )}
          {(['type', 'time'] as const).map((key) => (
            <Select key={key} value={state[key]} onValueChange={(v) => void set({ [key]: v })}>
              <SelectTrigger
                aria-label={key === 'type' ? 'File type' : 'Modified'}
                className={cn(
                  inputStyle,
                  triggerStyle,
                  'min-w-0 md:text-[14.5px] [&[data-state=open]>svg]:rotate-180'
                )}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="dashboard-menu filters-menu">
                {Object.entries({ type: types, time: times, group: groups }[key]).map(
                  ([v, label]) => (
                    <SelectItem value={v} key={v} className={cn(menuRowStyle, checkedRowStyle)}>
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
            className="ml-auto max-lg:size-[32px] max-lg:p-0 data-[active=true]:text-primary"
            data-active={state.group !== 'none'}
            aria-label="Group by"
            title="Group by"
          >
            <IconFilter2 />
            <span className="hidden lg:inline">
              {state.group === 'none' ? 'Group by' : groups[state.group]}
            </span>
            <IconChevronDown className="max-lg:hidden" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className={cn(menuStyle, 'max-w-[calc(100vw-1rem)]')}>
          {modes.map((group) => (
            <DropdownMenuItem
              key={group}
              className={cn(menuRowStyle, state.group === group && selectedRowStyle)}
              onSelect={() => void set({ group })}
            >
              {groups[group]}
              {state.group === group && <IconCheck className="ml-auto text-primary" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <DriveSort sort={sort} changeSort={changeSort} />
    </>
  )
}

export function DriveSort({
  sort,
  changeSort,
}: {
  sort: SortOrder
  changeSort: (field: SortField) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          className="max-lg:size-[32px] max-lg:p-0"
          aria-label="Sort by"
          title="Sort by"
        >
          {sort.direction === 'desc' ? <IconSortDescending /> : <IconSortAscending />}
          <span className="hidden lg:inline">
            {sort.field === 'modified' ? 'Last modified' : sort.field === 'size' ? 'Size' : 'Name'}
          </span>
          <IconChevronDown className="max-lg:hidden" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={cn(menuStyle, 'max-w-[calc(100vw-1rem)]')}>
        {(['name', 'size', 'modified'] as const).map((field) => (
          <DropdownMenuItem
            key={field}
            onSelect={() => changeSort(field)}
            className={cn(menuRowStyle, 'capitalize', sort.field === field && selectedRowStyle)}
          >
            {field}
            {field === sort.field && (sort.direction === 'asc' ? ' ↑' : ' ↓')}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function AccountFilter({
  compact = false,
  inline = false,
  readable,
  filters,
}: {
  compact?: boolean
  inline?: boolean
  readable: ReturnType<typeof useDriveActions>['readable']
  filters: ReturnType<typeof useDriveFilters>
}) {
  const [state, set] = filters
  return (
    <Multi
      compact={compact}
      inline={inline}
      names={new Map(readable.map((t) => [t.id, t.name]))}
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
  )
}

export function SourceFilters({
  providersOnly = false,
  inline = false,
  readable,
  filters,
}: {
  providersOnly?: boolean
  inline?: boolean
  readable: ReturnType<typeof useDriveActions>['readable']
  filters: ReturnType<typeof useDriveFilters>
}) {
  const [state, set] = filters
  return (
    <>
      {!providersOnly && <AccountFilter readable={readable} filters={filters} inline={inline} />}
      <Multi
        inline={inline}
        label="providers"
        options={new Map(readable.map((t) => [t.slug, t.provider || providerTitle(t.slug)]))}
        value={state.providers}
        change={(providers) => void set({ providers })}
      />
    </>
  )
}
