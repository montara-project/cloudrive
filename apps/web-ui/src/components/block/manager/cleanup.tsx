import { formatBytes } from '@cloudrive/shared/lib'
import { Button, LoadingRows } from '@cloudrive/shared/ui'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { TransferPrefill } from '@/lib/api/dtos/transfer-center'

import { cleanupQueries } from '@/lib/api/queries/manager-cleanup'

import CleanupDuplicates from './cleanup-duplicates'
import CleanupFolders from './cleanup-folders'
import CleanupList from './cleanup-list'
import { categories, counter, type Category } from './cleanup-model'
import CleanupScanBar from './cleanup-scan'
import { Failure, selectClass } from './parts'

const MB = 1024 ** 2
const sizes = { '50 MB': 50 * MB, '100 MB': 100 * MB, '500 MB': 500 * MB, '1 GB': 1024 * MB }
const ages = { '6 months': 182, '1 year': 365, '2 years': 730, '3 years': 1095 }

export default function Cleanup({
  wsId,
  owner,
  transfer,
}: {
  wsId: string
  owner: boolean
  transfer: (prefill: TransferPrefill) => void
}) {
  const [category, setCategory] = useState<Category>('large')
  const [filters, setFilters] = useState({
    account_id: '',
    min_bytes: 100 * MB,
    older_than_days: 365,
  })
  const summary = useQuery({
    ...cleanupQueries.summary(wsId, filters),
    placeholderData: keepPreviousData,
  })
  // The account picker must keep every account while one is selected.
  const all = useQuery(cleanupQueries.summary(wsId, { ...filters, account_id: '' }))
  if (summary.isPending || all.isPending) return <LoadingRows label="Loading clean up…" count={4} />
  if (summary.isError || all.isError)
    return (
      <Failure
        error={summary.error ?? all.error}
        retry={() => {
          void summary.refetch()
          void all.refetch()
        }}
      />
    )
  const accounts = all.data.accounts
  const view = `${category}/${JSON.stringify(filters)}`
  return (
    <div className="space-y-5">
      <CleanupScanBar wsId={wsId} accounts={accounts} />
      <div className="flex flex-wrap gap-3">
        <label className="flex min-w-0 flex-1 basis-56 flex-col gap-1 @2xl:max-w-xs">
          <span className="font-medium">Account</span>
          <select
            className={selectClass}
            value={filters.account_id}
            onChange={(event) => setFilters({ ...filters, account_id: event.target.value })}
          >
            <option value="">All accounts</option>
            {accounts.map((account) => (
              <option key={account.account_id} value={account.account_id}>
                {account.account_name}
              </option>
            ))}
          </select>
        </label>
        {category === 'large' && (
          <Preset
            label="At least"
            options={sizes}
            value={filters.min_bytes}
            change={(min_bytes) => setFilters({ ...filters, min_bytes })}
          />
        )}
        {category === 'old' && (
          <Preset
            label="Not changed for"
            options={ages}
            value={filters.older_than_days}
            change={(older_than_days) => setFilters({ ...filters, older_than_days })}
          />
        )}
      </div>
      <div
        role="group"
        aria-label="Clean up category"
        className="grid grid-cols-2 gap-2 @2xl:grid-cols-4"
      >
        {(Object.keys(categories) as Category[]).map((name) => {
          const total = counter(summary.data, name)
          return (
            <Button
              key={name}
              type="button"
              variant="outline"
              aria-pressed={category === name}
              className="h-auto min-h-14 min-w-0 flex-col items-start gap-0.5 px-3 py-2 text-left whitespace-normal aria-pressed:border-primary aria-pressed:bg-primary/5"
              onClick={() => setCategory(name)}
            >
              <span className="font-medium">{categories[name].label}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {!total
                  ? 'By account'
                  : name === 'shortcut' || name === 'empty'
                    ? `${total.count.toLocaleString()} to check`
                    : `${total.count.toLocaleString()} · ${formatBytes(total.bytes)}`}
              </span>
            </Button>
          )
        })}
      </div>
      <p className="text-muted-foreground">{categories[category].help}</p>
      {category === 'folders' ? (
        <CleanupFolders key={view} wsId={wsId} account={filters.account_id} />
      ) : category === 'duplicate' ? (
        <CleanupDuplicates key={view} wsId={wsId} account={filters.account_id} />
      ) : (
        <CleanupList
          key={view}
          wsId={wsId}
          owner={owner}
          category={category}
          filters={filters}
          transfer={transfer}
        />
      )}
    </div>
  )
}

function Preset({
  label,
  options,
  value,
  change,
}: {
  label: string
  options: Record<string, number>
  value: number
  change: (value: number) => void
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="font-medium">{label}</span>
      <select
        className={selectClass}
        value={value}
        onChange={(event) => change(Number(event.target.value))}
      >
        {Object.entries(options).map(([text, option]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}
