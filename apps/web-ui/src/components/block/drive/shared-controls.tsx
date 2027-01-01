import { cn } from '@cloudrive/shared/lib'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
} from '@cloudrive/shared/ui'
import {
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconSearch,
  IconSortAscending,
  IconSortDescending,
  IconCheck,
} from '@tabler/icons-react'
import { useState, type ReactNode } from 'react'

import googleDrive from '@/assets/googleDrive.svg'

export function EmptyBadge() {
  return (
    <span
      title="No files in the last completed scan"
      className="shrink-0 rounded bg-muted px-1.5 text-xs font-medium text-muted-foreground"
    >
      Empty
    </span>
  )
}

export function GoogleAccount({ name }: { name?: string }) {
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-2 wrap-anywhere">
      <img
        width={18}
        height={18}
        className="size-[18px] shrink-0"
        src={googleDrive}
        alt="Google Drive"
      />
      {name}
    </span>
  )
}

export const primaryButton =
  'h-10 rounded-full bg-[#0078d4] px-5 font-extrabold text-white hover:bg-[#0069bf] max-md:h-11'
export const listHeader =
  'sticky top-0 z-10 min-h-[38px] items-center border-b bg-card px-4 text-[13px] font-bold text-muted-foreground'

export function SharedEmpty({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: typeof IconSearch
  title: string
  description: string
  children?: ReactNode
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center pb-[7vh] pt-8">
      <div className="grid size-20 place-items-center rounded-[24px] bg-primary/10 text-primary">
        <Icon aria-hidden className="size-9" />
      </div>
      <h2 className="text-[26px] leading-tight font-black tracking-tight">{title}</h2>
      <p className="max-w-[510px] text-base text-muted-foreground wrap-anywhere">{description}</p>
      {children}
    </div>
  )
}

export function Search({
  label,
  value,
  change,
  className,
}: {
  label: string
  value: string
  change: (v: string) => void
  className?: string
}) {
  return (
    <div className={cn('relative min-w-0', className)}>
      <IconSearch className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground pointer-events-none" />
      <Input
        aria-label={label}
        type="search"
        placeholder={label}
        value={value}
        onChange={(e) => change(e.target.value)}
        className="h-[38px] rounded-[10px] pl-10 @max-[22rem]:text-sm border-border shadow-none max-md:h-11"
      />
    </div>
  )
}

export function Choice({
  label,
  icon: Icon,
  options,
  value,
  change,
}: {
  label: string
  icon: typeof IconSearch
  options: Map<string, string>
  value: string
  change: (v: string) => void
}) {
  const [term, setTerm] = useState('')
  const name = options.get(value) ?? label
  const active = !!value && options.has('')
  return (
    <DropdownMenu onOpenChange={() => setTerm('')}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          aria-label={label + ' · ' + name}
          className={cn(
            'min-w-0 max-w-full h-[38px] border-border @max-[22rem]:text-[13px] @max-[22rem]:gap-1 @max-[22rem]:px-2 rounded-[10px] shadow-none font-bold max-md:h-11',
            active && 'text-primary bg-primary/10'
          )}
        >
          <Icon className="text-muted-foreground" />
          <span className="max-w-44 truncate">{name}</span>
          <IconChevronDown className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-72 max-w-[90vw] overflow-auto">
        {options.size > 8 && (
          <Input
            type="search"
            aria-label={'Search ' + label}
            placeholder="Search"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key.length === 1) e.stopPropagation()
            }}
          />
        )}
        {[...options]
          .filter(([id, n]) => !id || n.toLowerCase().includes(term.toLowerCase()))
          .map(([id, n]) => (
            <DropdownMenuItem key={id} onSelect={() => change(id)} className="wrap-anywhere">
              {n}
              {id === value && <IconCheck className="ml-auto" />}
            </DropdownMenuItem>
          ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function useSharedSort(initial: string) {
  const [field, setField] = useState(initial)
  const [asc, setAsc] = useState(initial !== 'modified')
  function change(next: string) {
    setAsc(next === field ? !asc : next !== 'modified')
    setField(next)
  }
  return { field, asc, change }
}

export function SortMenu({
  sort,
  options,
}: {
  sort: ReturnType<typeof useSharedSort>
  options: Record<string, string>
}) {
  return (
    <Choice
      label="Sort by"
      icon={sort.asc ? IconSortAscending : IconSortDescending}
      options={new Map(Object.entries(options))}
      value={sort.field}
      change={sort.change}
    />
  )
}

export function usePage(total: number, size: number) {
  const [index, set] = useState(0)
  const pages = Math.max(1, Math.ceil(total / size))
  const page = Math.min(index, pages - 1)
  const start = page * size
  return { start, end: Math.min(total, start + size), page, pages, set }
}

export function Pager({
  page: p,
  total,
  label,
}: {
  page: ReturnType<typeof usePage>
  total: number
  label: string
}) {
  return (
    <footer className="mt-auto flex flex-wrap items-center gap-2 border-t px-4 min-h-14 py-1 text-[13px] font-semibold tabular-nums text-muted-foreground">
      <span className="mr-auto">
        {p.start + 1}–{p.end} of {total} {label}
      </span>
      {label === 'members' && (
        <span className="max-sm:hidden">
          Page {p.page + 1} of {p.pages}
        </span>
      )}
      <Button
        size="xs"
        mode="icon"
        variant="outline"
        className="max-sm:size-8 border-border shadow-none"
        disabled={!p.page}
        aria-label={'Previous ' + label}
        onClick={() => p.set(p.page - 1)}
      >
        <IconChevronLeft className="size-3.5" />
      </Button>
      <Button
        size="xs"
        mode="icon"
        variant="outline"
        className="max-sm:size-8 border-border shadow-none"
        disabled={p.page + 1 >= p.pages}
        aria-label={'Next ' + label}
        onClick={() => p.set(p.page + 1)}
      >
        <IconChevronRight className="size-3.5" />
      </Button>
    </footer>
  )
}

const colors = [
  'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200',
  'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
  'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200',
  'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200',
  'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200',
  'bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-200',
]
export function Initials({ name, small = false }: { name: string; small?: boolean }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase()
  return (
    <span
      aria-hidden
      className={cn(
        'inline-grid shrink-0 place-items-center rounded-full font-extrabold',
        small ? 'size-[26px] text-[11px]' : 'size-9 text-[13px]',
        colors[(initials.charCodeAt(0) || 0) % colors.length]
      )}
    >
      {initials}
    </span>
  )
}
