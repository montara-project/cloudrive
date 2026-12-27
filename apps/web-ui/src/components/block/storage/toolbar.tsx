import { providerBrandName } from '@cloudrive/shared/block'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@cloudrive/shared/ui'
import { IconSearch, IconRestore } from '@tabler/icons-react'
import { useEffect, useState } from 'react'

import type { Models } from '@/lib/api/models'
import type { StorageSummary } from '@/lib/api/services/types/storage-account'

export const statuses = ['active', 'expired', 'pending_auth', 'revoked', 'error'] as const
type Filters = { q: string; provider: string; status: string | null }
export default function Toolbar({
  providers,
  summary,
  filters,
  change,
  reset,
}: {
  providers: Models.Provider[]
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
  const trigger =
    'h-auto min-h-10 w-auto min-w-0 max-w-full flex-auto rounded-lg py-2 capitalize [&>svg]:shrink-0 max-md:[&>span]:line-clamp-2'
  const popup = 'max-w-[calc(100vw-16px)] capitalize [overflow-wrap:anywhere]'
  const padding = { top: 16, bottom: 16, left: 8, right: 8 }
  return (
    <div className="flex flex-wrap gap-2">
      <label className="flex min-w-0 grow basis-full items-center gap-2 rounded-lg border border-input bg-background px-3 py-2 focus-within:ring-1 focus-within:ring-primary md:basis-56">
        <IconSearch className="size-4 text-muted-foreground" />
        <input
          className="min-w-0 grow text-base md:text-sm placeholder:text-muted-foreground outline-none"
          type="search"
          aria-label="Search accounts"
          maxLength={100}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Search accounts"
        />
      </label>
      <Select
        value={filters.provider || 'all'}
        onValueChange={(provider) => change({ provider: provider === 'all' ? '' : provider })}
      >
        <SelectTrigger aria-label="Provider" className={trigger + ' md:max-w-48'}>
          <SelectValue />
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
          <SelectValue />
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
        className="min-h-10 rounded-lg border px-3 hover:bg-muted"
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
