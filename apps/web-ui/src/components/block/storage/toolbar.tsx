import { providerBrandName } from '@cloudrive/shared/block'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@cloudrive/shared/ui'
import { IconSearch, IconRestore } from '@tabler/icons-react'
import { Cloud, CircleDot } from 'lucide-react'
import { useEffect, useState } from 'react'

import type { Models } from '@/lib/api/models'
import type { StorageSummary } from '@/lib/api/services/types/storage-account'

import { connectionProviders } from './connection-providers'

export const statuses = ['active', 'expired', 'pending_auth', 'revoked', 'error'] as const
type Filters = { q: string; provider: string; status: string | null }
export default function Toolbar({
  providers,
  summary,
  total,
  filters,
  change,
  reset,
}: {
  providers: Models.Provider[]
  total: number
  summary?: StorageSummary
  filters: Filters
  change: (filters: Partial<Filters>) => void
  reset: () => void
}) {
  const [value, setValue] = useState(filters.q)
  const [previous, setPrevious] = useState(filters.q)
  if (previous !== filters.q) {
    setPrevious(filters.q)
    setValue(filters.q)
  }
  useEffect(() => {
    if (value === filters.q) return
    const timer = setTimeout(() => change({ q: value }), 300)
    return () => clearTimeout(timer)
  }, [value, filters.q, change])
  const selected = providers.find((p) => p.id === filters.provider)
  const logo = selected && connectionProviders.get(selected.slug)?.src
  const trigger =
    'h-auto min-h-10 w-auto min-w-0 max-w-full flex-auto @3xl:flex-none rounded-[10px] py-2 shadow-none font-bold @max-lg:px-2 @max-lg:text-[13px] @max-lg:[&>svg:first-child]:hidden [&>svg]:shrink-0 max-md:[&>span]:line-clamp-2'
  const popup = 'max-w-[calc(100vw-16px)] capitalize [overflow-wrap:anywhere]'
  const padding = { top: 16, bottom: 16, left: 8, right: 8 }
  return (
    <div className="flex flex-wrap items-center gap-2.5 @max-lg:grid @max-lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_40px] @max-lg:gap-1.5">
      <h2 className="col-span-full mr-auto flex basis-full items-center gap-3 text-xl font-black @4xl:basis-auto">
        Accounts{' '}
        <span className="text-base font-bold text-muted-foreground">
          {summary && total !== summary.accounts_total
            ? total + ' of ' + summary.accounts_total
            : total}
        </span>
      </h2>
      <label className="col-span-full flex min-h-10 min-w-0 grow basis-full @4xl:max-w-[304px] items-center gap-2 rounded-lg border border-input bg-background px-3 py-2 focus-within:ring-1 focus-within:ring-primary @2xl:basis-44">
        <IconSearch className="size-4 text-muted-foreground" />
        <input
          className="min-w-0 grow text-base md:text-sm placeholder:text-muted-foreground outline-none"
          type="search"
          aria-label="Search accounts"
          maxLength={100}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Search name or email"
        />
      </label>
      <Select
        value={filters.provider || 'all'}
        onValueChange={(provider) => change({ provider: provider === 'all' ? '' : provider })}
      >
        <SelectTrigger
          aria-label="Provider"
          className={
            trigger +
            ' md:max-w-48' +
            (selected ? ' border-[#bcdcff] bg-[#eff6ff] text-primary dark:bg-primary/10' : '')
          }
        >
          {logo ? <img src={logo} alt="" width={16} height={16} /> : <Cloud size={16} />}{' '}
          <SelectValue>
            {selected ? providerBrandName(selected.slug, selected.name) : undefined}
          </SelectValue>
        </SelectTrigger>
        <SelectContent className={popup} collisionPadding={padding}>
          <SelectItem value="all">All providers</SelectItem>
          {filters.provider &&
            filters.provider !== 'all' &&
            !providers.some((p) => p.id === filters.provider) && (
              <SelectItem value={filters.provider} disabled>
                Selected provider
              </SelectItem>
            )}
          {providers.map((p) => (
            <SelectItem key={p.id} value={p.id}>
              {providerBrandName(p.slug, p.name)} (
              {summary?.by_provider.find((b) => b.provider_id === p.id)?.count ?? 0})
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={filters.status ?? 'all'}
        onValueChange={(status) => change({ status: status === 'all' ? null : status })}
      >
        <SelectTrigger aria-label="Status" className={trigger + ' md:max-w-36'}>
          <CircleDot size={16} /> <SelectValue />
        </SelectTrigger>
        <SelectContent className={popup} collisionPadding={padding}>
          <SelectItem value="all">All statuses</SelectItem>
          {statuses.map((s) => (
            <SelectItem key={s} value={s}>
              {s.replace('_', ' ')}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <button
        title="Reset filters"
        aria-label="Reset filters"
        className="grid size-10 place-items-center rounded-lg border hover:bg-muted"
        onClick={() => {
          setValue('')
          reset()
        }}
      >
        <IconRestore className="size-4" />
      </button>
    </div>
  )
}
