import { formatBytes } from '@cloudrive/shared/lib'
import {
  Button,
  LoadingRows,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import {
  IconFile,
  IconHistory,
  IconCopy,
  IconFileSearch,
  IconLinkOff,
  IconFolder,
  IconTrash,
  IconFolders,
  IconChevronRight,
  IconDatabase,
} from '@tabler/icons-react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { createPortal } from 'react-dom'

import type { TransferPrefill } from '@/lib/api/dtos/transfer-center'

import { cleanupQueries } from '@/lib/api/queries/manager-cleanup'

import { AccountPicker } from './account-picker'
import CleanupDuplicates from './cleanup-duplicates'
import CleanupFolders from './cleanup-folders'
import CleanupList from './cleanup-list'
import { categories, counter, type Category } from './cleanup-model'
import CleanupScanBar from './cleanup-scan'
import { FirstConnection } from './first-connection'
import { Failure } from './parts'

const MB = 1024 ** 2
const sizes = { '50 MB': 50 * MB, '100 MB': 100 * MB, '500 MB': 500 * MB, '1 GB': 1024 * MB }
const ages = { '6 months': 182, '1 year': 365, '2 years': 730, '3 years': 1095 }

export default function Cleanup({
  wsId,
  owner,
  slot,
  transfer,
}: {
  wsId: string
  slot: HTMLDivElement | null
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
        size="page"
        error={summary.error ?? all.error}
        retry={() => {
          void summary.refetch()
          void all.refetch()
        }}
      />
    )
  const accounts = all.data.accounts
  const view = `${category}/${JSON.stringify(filters)}`

  if (!accounts.length) return <FirstConnection wsId={wsId} tab="cleanup" />
  const icons = {
    large: IconFile,
    old: IconHistory,
    duplicate: IconCopy,
    orphaned: IconFileSearch,
    shortcut: IconLinkOff,
    empty: IconFolder,
    trash: IconTrash,
    folders: IconFolders,
  }
  const current = counter(summary.data, category)
  return (
    <div className="grid min-w-0 gap-6 @4xl:grid-cols-[22%_minmax(0,1fr)]">
      {slot && createPortal(<CleanupScanBar wsId={wsId} accounts={accounts} />, slot)}
      <aside className="min-w-0">
        <h2 className="mb-2 text-xl font-extrabold leading-10">Scan results</h2>
        <div
          role="group"
          aria-label="Clean up category"
          className="flex gap-1 overflow-x-auto @4xl:flex-col"
        >
          {(Object.keys(categories) as Category[]).map((name) => {
            const total = counter(summary.data, name)
            const Icon = icons[name]
            return (
              <Button
                key={name}
                variant="ghost"
                aria-pressed={category === name}
                className="h-auto min-h-11 shrink-0 flex-wrap justify-start gap-2 rounded-xl px-3 font-bold aria-pressed:bg-[#e6f2ff] aria-pressed:text-primary dark:aria-pressed:bg-blue-950 @4xl:min-h-[58px]"
                onClick={() => setCategory(name)}
              >
                <Icon />
                {categories[name].label}
                {total ? (
                  <>
                    <span className="text-xs">{total.count}</span>
                    {name !== 'empty' && name !== 'shortcut' && (
                      <span className="ml-auto text-[13px] font-semibold">
                        {formatBytes(total.bytes)}
                      </span>
                    )}
                  </>
                ) : (
                  <IconChevronRight className="ml-auto" />
                )}
              </Button>
            )
          })}
        </div>
        <div className="mt-2 border-t p-3 text-sm">
          <strong>Before you delete</strong>
          <p className="mt-1 text-muted-foreground">
            A file can appear in more than one category. Moving it to Trash won’t free space until
            you empty Trash.
          </p>
        </div>
      </aside>
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xl font-extrabold">{categories[category].label}</h2>
          <span className="mr-auto text-sm text-muted-foreground">
            {current && current.count + ' ' + (category === 'empty' ? 'folders' : 'files')}
            {current?.bytes != null && category !== 'empty' && category !== 'shortcut'
              ? ' · ' + formatBytes(current.bytes)
              : ''}
          </span>
          <AccountPicker
            label="Account"
            allowAll
            accounts={accounts}
            value={filters.account_id}
            onChange={(account_id) => setFilters({ ...filters, account_id })}
          />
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
        {category !== 'large' && (
          <p className="text-muted-foreground">{categories[category].help}</p>
        )}
        {category === 'folders' ? (
          <CleanupFolders key={view} wsId={wsId} account={filters.account_id} />
        ) : category === 'duplicate' ? (
          <CleanupDuplicates key={view} wsId={wsId} account={filters.account_id} />
        ) : (
          <CleanupList
            total={current?.count ?? 0}
            key={view}
            wsId={wsId}
            owner={owner}
            category={category}
            filters={filters}
            transfer={transfer}
          />
        )}
      </div>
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
    <div className="flex flex-col gap-1.5 @max-sm:w-full">
      <Select
        value={String(value)}
        onValueChange={(next) => change(Number(next))}
        indicatorPosition="right"
      >
        <SelectTrigger
          aria-label={label}
          className="h-10 w-full rounded-xl border-border shadow-none font-bold"
        >
          <IconDatabase size={16} />
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(options).map(([text, option]) => (
            <SelectItem key={option} value={String(option)}>
              {label} {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
