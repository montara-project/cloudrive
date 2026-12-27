import { providerBrandName } from '@cloudrive/shared/block'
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
  const select =
    'min-w-0 rounded-lg border border-input bg-background px-2 py-2 text-base md:text-sm capitalize'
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
      <select
        aria-label="Provider"
        className={select + ' flex-auto md:max-w-48'}
        value={filters.provider}
        onChange={(e) => change({ provider: e.target.value })}
      >
        <option value="">All providers</option>
        {providers.map((p) => (
          <option key={p.id} value={p.id}>
            {providerBrandName(p.slug, p.name)} (
            {summary?.by_provider.find((b) => b.provider_id === p.id)?.count ?? 0})
          </option>
        ))}
      </select>
      <select
        aria-label="Status"
        className={select + ' flex-auto md:max-w-36'}
        value={filters.status ?? ''}
        onChange={(e) => change({ status: e.target.value || null })}
      >
        <option value="">All statuses</option>
        {statuses.map((s) => (
          <option key={s} value={s}>
            {s.replace('_', ' ')}
          </option>
        ))}
      </select>
      <button
        title="Reset filters"
        aria-label="Reset filters"
        className="rounded-lg border px-3 hover:bg-muted"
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
