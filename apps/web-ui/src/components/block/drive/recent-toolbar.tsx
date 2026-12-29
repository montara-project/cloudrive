import { cn } from '@cloudrive/shared/lib'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Input,
} from '@cloudrive/shared/ui'
import {
  IconCalendar,
  IconChevronDown,
  IconCloud,
  IconFile,
  IconPhotoVideo,
  IconSearch,
  IconSortAscending,
  IconSortDescending,
  IconStack2,
  IconX,
} from '@tabler/icons-react'

import type { RecentFilters } from './recent-display'

import { DriveViewToggle } from './drive-view-toggle'

const types = {
  '': 'File type',
  media: 'Photos & videos',
  image: 'Photos',
  video: 'Videos',
  pdf: 'PDFs',
  document: 'Documents',
  spreadsheet: 'Spreadsheets',
  presentation: 'Presentations',
  audio: 'Audio',
  archive: 'Archives',
  code: 'Code',
  folder: 'Folders',
  other: 'Other',
}

export function RecentToolbar({
  filters,
  starred = false,
  sources,
  change,
  view,
  setView,
}: {
  starred?: boolean
  filters: RecentFilters
  sources: Map<string, string>
  change: (patch: Partial<RecentFilters>) => void
  view: string
  setView: (value: string) => void
}) {
  const searchLabel = starred ? 'Search starred files and folders' : 'Search recent files'
  function menu(
    field: keyof RecentFilters,
    label: string,
    Icon: typeof IconFile,
    options: Record<string, string>
  ) {
    const value = filters[field]
    const filter = '' in options
    const active = !!value && filter
    const name = options[value] ?? 'Unavailable source'
    return (
      <div
        className={cn(
          'flex min-w-0 max-w-full items-center rounded-[10px] border font-bold',
          filter && '@max-[30rem]:flex-1',
          active && 'border-primary/30 bg-primary/10 text-primary'
        )}
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              aria-label={label + ': ' + name}
              title={name}
              className={cn(
                'h-9 min-w-0 gap-2 rounded-[9px] px-3 font-bold max-md:h-11',
                filter
                  ? '@max-[30rem]:w-full @max-[30rem]:px-1 @max-[30rem]:gap-1'
                  : '@max-[64rem]:w-11 @max-[64rem]:p-0',
                active && 'pr-0 text-primary'
              )}
            >
              <Icon className={filter ? '@max-[30rem]:hidden' : ''} />
              <span className={cn('truncate max-w-44', !filter && '@max-[64rem]:hidden')}>
                {value === 'media' ? (
                  <>
                    <span className="@max-[30rem]:hidden">{name}</span>
                    <span className="@min-[30rem]:hidden">Media</span>
                  </>
                ) : (
                  name
                )}
              </span>
              {!active && (
                <IconChevronDown
                  className={cn(
                    'size-3.5 text-muted-foreground',
                    filter ? '@max-[40rem]:hidden' : '@max-[64rem]:hidden'
                  )}
                />
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="max-h-72 max-w-[min(22rem,90vw)] overflow-y-auto"
          >
            <DropdownMenuRadioGroup value={value} onValueChange={(v) => change({ [field]: v })}>
              {Object.entries(options).map(([key, name]) => (
                <DropdownMenuRadioItem key={key} value={key} className="wrap-anywhere">
                  {name}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {active && (
          <Button
            variant="ghost"
            size="icon"
            className="size-8 shrink-0 text-primary max-md:size-11 @max-[30rem]:hidden"
            aria-label={'Clear ' + label}
            onClick={() => change({ [field]: '' })}
          >
            <IconX className="size-3.5" />
          </Button>
        )}
      </div>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-2.5 @max-[40rem]:gap-1.5">
      <div
        className={cn(
          'relative min-w-0 flex-[1_1_12rem] @max-[48rem]:basis-full',
          starred ? '@min-[64rem]:max-w-[360px]' : '@min-[64rem]:max-w-[335px]'
        )}
      >
        <IconSearch className="pointer-events-none absolute top-1/2 left-3.5 size-[17px] -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={filters.search}
          onChange={(e) => change({ search: e.target.value })}
          placeholder={searchLabel}
          aria-label={searchLabel}
          className="h-[38px] rounded-[10px] border-border px-10 placeholder-shown:pr-2 @max-[22rem]:placeholder:text-sm font-semibold shadow-none max-md:h-11 [&::-webkit-search-cancel-button]:hidden"
        />
        {filters.search && (
          <Button
            variant="ghost"
            size="icon"
            className="absolute top-1/2 right-0 size-9 -translate-y-1/2 text-muted-foreground max-md:size-11"
            aria-label="Clear search"
            onClick={() => change({ search: '' })}
          >
            <IconX />
          </Button>
        )}
      </div>
      {menu('source', starred ? 'account' : 'source', IconCloud, {
        '': starred ? 'All accounts' : 'All sources',
        ...Object.fromEntries(sources),
      })}
      {menu('type', 'file type', filters.type === 'media' ? IconPhotoVideo : IconFile, types)}
      {menu('time', 'date filter', IconCalendar, {
        '': 'Any time',
        '1d': 'Today',
        '7d': 'Last 7 days',
        '30d': 'Last 30 days',
      })}
      <div className="ml-auto flex max-w-full flex-wrap items-center justify-end @max-[30rem]:w-full @max-[30rem]:justify-start @max-[30rem]:[&>div:last-child]:ml-auto gap-2.5 @max-[40rem]:gap-1.5 [&>div:last-child]:ml-0 [&>div:last-child]:rounded-[10px] [&>div:last-child]:p-1 [&>div:last-child_button]:size-[30px] max-md:[&>div:last-child_button]:size-11 [&>div:last-child_button[aria-pressed=true]]:text-blue-700 dark:[&>div:last-child_button[aria-pressed=true]]:text-blue-300">
        {!starred &&
          menu('group', 'Group by', IconStack2, {
            date: 'By date',
            source: 'By source',
            none: 'No grouping',
          })}
        {menu(
          'order',
          'Sort by',
          filters.order === 'asc' || filters.order === 'name'
            ? IconSortAscending
            : IconSortDescending,
          starred
            ? { desc: 'Last modified', asc: 'Oldest first', name: 'Name', size: 'Largest first' }
            : { desc: 'Newest first', asc: 'Oldest first' }
        )}
        <DriveViewToggle view={view} setView={setView} />
      </div>
    </div>
  )
}
