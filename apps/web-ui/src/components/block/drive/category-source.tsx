import { hrefToLocation } from '@cloudrive/shared/lib'
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@cloudrive/shared/ui'
import {
  IconAlertTriangle,
  IconChevronRight,
  IconInfoCircle,
  IconLock,
  IconStack2,
} from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'

import type { CategorySource } from '@/lib/api/services/types/s3'

import googleDrive from '@/assets/googleDrive.svg'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { categorySources, sourceLabels } from '@/lib/category-sources'

import type { useDriveActions } from './drive-actions'

import { accountHealth, plural } from '../dashboard/dashboard-model'

export function SourcePicker({
  source,
  change,
}: {
  source?: CategorySource
  change: (next: CategorySource | null) => void
}) {
  const picker = (
    <Select
      value={source ?? 'all'}
      onValueChange={(value) => change(categorySources.find((key) => key === value) ?? null)}
    >
      <SelectTrigger
        aria-label={source ? 'File source, ' + sourceLabels[source] : 'File source'}
        className={
          source
            ? 'h-10 w-fit min-w-0 gap-2.5 border-0 bg-transparent p-0 text-2xl font-black tracking-tight shadow-none md:text-[28px] max-md:h-11 dark:bg-transparent [&>svg]:text-muted-foreground'
            : 'h-9 min-w-0 flex-1 gap-2 text-sm @max-[23rem]:gap-1 @max-[23rem]:px-2 @max-[23rem]:text-[0.8125rem] @min-[46rem]:ml-auto @min-[46rem]:w-fit @min-[46rem]:max-w-52 @min-[46rem]:flex-none @min-[46rem]:border-transparent @min-[46rem]:bg-transparent @min-[46rem]:pr-0 @min-[46rem]:font-bold @min-[46rem]:shadow-none'
        }
      >
        {source ? (
          <img src={googleDrive} alt="" className="size-[25px] shrink-0" />
        ) : (
          <IconStack2 className="size-4 shrink-0 text-muted-foreground @max-[23rem]:hidden" />
        )}
        <span className="min-w-0 flex-1 truncate text-left">
          <SelectValue />
        </span>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All sources</SelectItem>
        {categorySources.map((key) => (
          <SelectItem key={key} value={key}>
            {sourceLabels[key]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
  if (!source) return picker
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      <h1>{picker}</h1>
      {source !== 'my_drive' && (
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-muted px-2.5 py-1 text-[13px] font-bold text-muted-foreground">
          <IconLock className="size-4" />
          Read-only in Cloudrive
        </span>
      )}
    </div>
  )
}

export function SourceSummary({
  source,
  count,
  scopeCount,
  more,
  actions,
  accounts,
}: {
  source: CategorySource
  count: number
  scopeCount: number
  more: boolean
  actions: ReturnType<typeof useDriveActions>
  accounts: string
}) {
  const { orgId, wsId } = useWorkspaceContext()
  const selected = new Set(accounts.split(','))
  const needsSignIn =
    source === 'my_drive'
      ? actions.accounts.filter(
          (a) =>
            a.provider_id === actions.googleProviderId &&
            (!accounts || selected.has(a.id)) &&
            accountHealth(undefined, [a]).needSignIn
        )
      : []
  return (
    <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 text-muted-foreground">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <strong className="text-[15px] font-extrabold text-[#14243C] dark:text-foreground">
          {count.toLocaleString()}
          {more ? '+' : ''} {count === 1 && !more ? 'file' : 'files'}
        </strong>
        {scopeCount > 0 && (
          <span>
            {source === 'shared_with_me' ? 'shared with' : 'across'}{' '}
            {plural(scopeCount, source === 'shared_drive' ? 'shared drive' : 'account')}
          </span>
        )}
      </div>
      {source === 'unlinked' && (
        <p className="flex items-center gap-1.5">
          <IconInfoCircle className="size-4 shrink-0 text-primary" />
          Cloudrive can see these files but can’t find a path to them in My Drive.
        </p>
      )}
      {needsSignIn.length > 0 && (
        <Link
          {...hrefToLocation('/storage?' + new URLSearchParams({ org: orgId, ws: wsId }))}
          className="flex min-w-0 items-center gap-1.5 font-bold text-amber-800 hover:underline dark:text-amber-300"
        >
          <IconAlertTriangle className="size-4 shrink-0" />
          <span className="truncate">
            {needsSignIn.length === 1
              ? (actions.names.get(needsSignIn[0].id) ?? 'Account') + ' needs'
              : plural(needsSignIn.length, 'account') + ' need'}{' '}
            sign-in
          </span>
          <IconChevronRight className="size-3.5 shrink-0" />
        </Link>
      )}
    </div>
  )
}
