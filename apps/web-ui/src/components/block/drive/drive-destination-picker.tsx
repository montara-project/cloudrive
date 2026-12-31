import { useAppForm } from '@cloudrive/shared/hooks'
import { cn, formatBytes } from '@cloudrive/shared/lib'
import {
  LoadingRows,
  BusyLabel,
  Button,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
} from '@cloudrive/shared/ui'
import { IconArrowUp, IconChevronRight, IconFolderOpen, IconFolder } from '@tabler/icons-react'
import { useSelector } from '@tanstack/react-form'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { AccountIdentity } from '@/components/layout/account-identity'
import { PoolItemNameSchema } from '@/lib/api/dtos/pools'
import { queries } from '@/lib/api/queries'

import type { Destination } from './upload-queue'

import { labelStyle, required } from '../storage/connection-dialog-field'
import { ConnectionDialogShell } from '../storage/connection-dialog-shell'
import { inputStyle } from '../storage/connection-fields'
import { usePoolDestinations } from '../virtual-pools/use-pool-destinations'
import {
  isDestinationFolder,
  rememberDestination,
  suggestedDestination,
} from './destination-folder'

export type Target = Destination & { kind: string; slug: string; provider: string }
export type Location = { account: string; prefix: string }
/** Work done inside the dialog, which stays open and busy until `confirm` settles. */
type Task = {
  title: string
  description: string
  confirm: string
  busy: string
  /** Asks for a name too. */
  naming?: boolean
}
export const newFolderTask: Task = {
  title: 'New folder',
  description: 'Name the folder, then choose where to create it.',
  confirm: 'Create folder',
  busy: 'Creating…',
  naming: true,
}

const itemStyle =
  'min-h-[54px] rounded-lg ps-3 text-[15px] font-extrabold wrap-anywhere data-[state=checked]:bg-[#EAF4FF] data-[state=checked]:text-[#006ABF] dark:data-[state=checked]:bg-primary/10 dark:data-[state=checked]:text-primary'

export function DriveQuota({
  account,
  className = 'text-xs text-muted-foreground',
}: {
  account: string
  className?: string
}) {
  const { data } = useQuery({
    ...queries.storageAccounts.quota(account),
    retry: false,
    staleTime: 60000,
    refetchOnWindowFocus: false,
  })
  if (!data?.total_bytes || data.pending || data.unavailable) return null
  return (
    <span className={className}>
      {formatBytes(Math.max(0, data.total_bytes - data.used_bytes))} free of{' '}
      {formatBytes(data.total_bytes)}
    </span>
  )
}

export function DriveDestinationPicker({
  wsId,
  targets,
  files,
  initial,
  task,
  confirm,
  close,
  toPool,
}: {
  wsId: string
  targets: Target[]
  files: File[]
  initial?: Location
  task?: Task
  confirm: (target: Target, prefix: string, name: string) => void | Promise<void>
  close: () => void
  /** Hands over to the pool dialog. Missing when a pool cannot be the destination. */
  toPool?: (pool: string) => void
}) {
  const [suggested] = useState(() => initial ?? suggestedDestination(wsId, targets))
  const [{ account, prefix }, select] = useState(suggested)
  const target = targets.find((t) => t.id === account)
  const { pools } = usePoolDestinations(wsId, !!toPool)
  // A missing Local folder lists as empty, just like a valid empty directory.
  // Verify stored paths against their parent before offering a write.
  const fromSuggestion =
    !!target && !!prefix && suggested.account === account && suggested.prefix.startsWith(prefix)
  const parent = prefix.slice(0, prefix.lastIndexOf('/', prefix.length - 2) + 1)
  const check = useQuery({
    ...queries.s3.buckets.starredFolder(wsId, account, parent),
    enabled: fromSuggestion,
    refetchOnMount: 'always',
    select: (entries) =>
      entries.some((e) => isDestinationFolder(e, account) && parent + e.name + '/' === prefix),
  })
  const checking = fromSuggestion && check.isFetching
  const unavailable = fromSuggestion && !checking && (!check.isSuccess || !check.data)
  const listing = useInfiniteQuery({
    ...queries.drive.list(wsId, prefix, account),
    enabled: !!target && !unavailable && !checking,
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const partial = listing.data?.pages.some((page) => page.metadata.partial)
  const folders =
    listing.data?.pages.flatMap((page) =>
      page.data.filter((entry) => isDestinationFolder(entry, account))
    ) ?? []
  const segments = prefix.split('/').filter(Boolean)
  const loading = checking || listing.isFetching
  const failed = unavailable || listing.isError || partial
  const ready = !!target && !loading && !failed && listing.isSuccess
  // React Query resets isFetchedAfterMount for each account/path key. Keep
  // the live list during background refresh, but hide cached rows on entry.
  const showLoading = loading && !listing.isFetchedAfterMount && !listing.isFetchingNextPage
  const pathRef = useRef<HTMLElement>(null)
  function navigate(prefix: string) {
    select({ account, prefix })
    pathRef.current?.focus()
  }
  const [opener] = useState(() => document.activeElement)
  function submit(name: string) {
    if (!ready) return
    rememberDestination(wsId, account, prefix)
    return confirm(target, prefix, name)
  }
  const form = useAppForm({
    defaultValues: { name: '' },
    validators: { onSubmit: task?.naming ? PoolItemNameSchema : undefined },
    onSubmit: ({ value }) => submit(value.name.trim()),
  })
  const working = useSelector(form.store, (state) => state.isSubmitting)
  return (
    <ConnectionDialogShell
      open
      onOpenChange={(open) => {
        if (!open && !working) close()
      }}
      opener={opener}
      wide={false}
      oauth={false}
      busy={working}
      title={task?.title ?? 'Choose destination'}
      description={
        task
          ? task.description
          : files.length
            ? files.length +
              (files.length === 1 ? ' file · ' : ' files · ') +
              formatBytes(files.reduce((n, f) => n + f.size, 0))
            : 'Select an account, then open a folder or use the root.'
      }
      onSubmit={(e) => {
        e.preventDefault()
        // React bubbles events through portals, so an outer form would submit too.
        e.stopPropagation()
        // Without a task this stays synchronous: browsers open a file chooser only during the click.
        if (task) void form.handleSubmit()
        else void submit('')
      }}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={working}
            onClick={close}
            className="h-11 rounded-full border-border px-[18px] font-bold shadow-none sm:h-[42px] sm:text-[14.5px]"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={!ready || working}
            className="h-11 max-w-full rounded-full bg-[#0078D4] px-[19px] font-extrabold text-white hover:bg-[#0069BF] sm:h-[42px] sm:text-[15px] sm:px-5!"
          >
            {task ? (
              working ? (
                <BusyLabel>{task.busy}</BusyLabel>
              ) : (
                task.confirm
              )
            ) : files.length ? (
              'Confirm and upload'
            ) : (
              'Confirm destination'
            )}
          </Button>
        </>
      }
    >
      {task?.naming && (
        <div className="mt-4 [&_label]:text-[14.5px] [&_label]:font-extrabold">
          <form.AppField
            name="name"
            children={(field) => (
              <field.TextField
                label="Folder name"
                placeholder="Untitled folder"
                asterisk
                maxLength={255}
                autoComplete="off"
                autoFocus
                disabled={working}
              />
            )}
          />
        </div>
      )}
      <div className="mt-4 flex min-w-0 flex-col gap-2">
        <label htmlFor="destination-account" className={labelStyle}>
          Account {required}
        </label>
        <Select
          indicatorPosition="right"
          required
          value={target?.id ?? ''}
          onValueChange={(value) =>
            pools.some((pool) => pool.id === value)
              ? toPool?.(value)
              : select({ account: value, prefix: '' })
          }
        >
          <SelectTrigger
            id="destination-account"
            title={target?.name}
            className={cn(
              inputStyle,
              'h-[50px] w-full min-w-0 px-[15px] text-left font-bold data-[state=open]:border-[#0078D4] data-[state=open]:ring-1 data-[state=open]:ring-[#0078D4] [&[data-state=open]>svg]:rotate-180 sm:text-[15px] [&>span]:min-w-0 [&>span]:flex-1'
            )}
          >
            <SelectValue placeholder="Select an account">
              {target && <AccountIdentity {...target} />}
            </SelectValue>
          </SelectTrigger>
          <SelectContent
            collisionPadding={12}
            className="w-(--radix-select-trigger-width) rounded-[13px] font-nunito shadow-[0_10px_32px_#0D203C24]"
          >
            {targets.map((t) => (
              <SelectItem key={t.id} textValue={t.name} value={t.id} className={itemStyle}>
                <AccountIdentity
                  wrap
                  name={t.name}
                  slug={t.slug}
                  brand={t.brand}
                  provider={t.provider}
                />
              </SelectItem>
            ))}
            {toPool && pools.length > 0 && (
              <SelectGroup>
                <SelectLabel className="ps-3">Storage pools</SelectLabel>
                {pools.map(({ id, name, slug, provider }) => (
                  <SelectItem key={id} textValue={name} value={id} className={itemStyle}>
                    <AccountIdentity wrap name={name} slug={slug} provider={provider} />
                  </SelectItem>
                ))}
              </SelectGroup>
            )}
          </SelectContent>
        </Select>
        {target && (
          <DriveQuota
            account={account}
            className="text-[14.5px] leading-[22px] font-semibold text-[#526781] dark:text-muted-foreground"
          />
        )}
      </div>
      {target && (
        <div className="mt-4 flex min-h-[130px] flex-col overflow-hidden rounded-[11px] border border-[#C6D8F0] dark:border-input">
          <nav
            ref={pathRef}
            tabIndex={-1}
            aria-label="Destination path"
            className="flex shrink-0 flex-wrap items-center gap-1 border-b border-[#C6D8F0] bg-[#F8FAFD] px-2 py-1.5 text-sm focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:border-input dark:bg-muted/50"
          >
            {prefix && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label="Up one level"
                onClick={() => navigate(parent)}
              >
                <IconArrowUp />
              </Button>
            )}
            <button
              type="button"
              className="flex h-8 shrink-0 items-center gap-2 rounded-md px-2 font-semibold enabled:hover:bg-accent"
              aria-current={!prefix ? 'location' : undefined}
              disabled={!prefix}
              onClick={() => navigate('')}
            >
              <IconFolderOpen className="size-4 text-primary" /> Root
            </button>
            {prefix && (
              <>
                <IconChevronRight className="size-4 shrink-0 text-muted-foreground" />
                {segments.length > 1 && (
                  <>
                    {segments.length > 2 && <span aria-hidden="true">…</span>}
                    <button
                      type="button"
                      className="max-w-[25%] truncate rounded px-1 py-1 hover:bg-accent"
                      title={parent}
                      onClick={() => navigate(parent)}
                    >
                      {segments.at(-2)}
                    </button>
                    <IconChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </>
                )}
                <span
                  aria-current="location"
                  title={prefix}
                  className="min-w-24 flex-1 truncate font-semibold"
                >
                  {segments.at(-1)}
                </span>
              </>
            )}
          </nav>
          <div
            key={JSON.stringify([account, prefix])}
            className="scrollbar-seamless max-h-64 min-h-0 flex-1 overflow-y-auto p-1 text-sm [@media(max-height:600px)]:max-h-[38dvh]"
            aria-busy={loading && !showLoading}
          >
            {showLoading ? (
              <LoadingRows label="Loading folders…" count={3} className="px-2" />
            ) : failed ? (
              <div role="alert" className="flex flex-wrap items-center justify-center gap-2 p-3">
                <span>Can’t open this location.</span>
                {prefix && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-[34px] rounded-full border-border px-4 font-bold shadow-none"
                    onClick={() => navigate('')}
                  >
                    Back to Root
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-[34px] rounded-full border-border px-4 font-bold shadow-none"
                  onClick={() => void (unavailable ? check.refetch() : listing.refetch())}
                >
                  Retry
                </Button>
              </div>
            ) : (
              <>
                {folders.length ? (
                  folders.map((folder) => (
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-auto min-h-11 w-full justify-start rounded-lg px-3 py-2 text-left text-[14.5px] font-semibold whitespace-normal [&_svg]:max-w-[20px]"
                      key={folder.id || folder.name}
                      title={folder.name}
                      onClick={() => navigate(prefix + folder.name + '/')}
                    >
                      <IconFolder className="shrink-0 text-primary" />
                      <span className="min-w-0 wrap-anywhere">{folder.name}</span>
                      <IconChevronRight className="ms-auto shrink-0 text-muted-foreground" />
                    </Button>
                  ))
                ) : (
                  <div
                    role="status"
                    className="flex flex-col items-center gap-1 px-2 py-4 text-center"
                  >
                    <IconFolder className="mb-1 size-6 text-muted-foreground" />
                    <p className="font-medium">
                      {listing.hasNextPage
                        ? 'No writable folders shown yet'
                        : 'No writable subfolders'}
                    </p>
                    <p className="text-muted-foreground">
                      You can select this location
                      {listing.hasNextPage ? ' or load more items.' : '.'}
                    </p>
                  </div>
                )}
                {listing.hasNextPage && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full rounded-full font-bold text-primary"
                    disabled={loading}
                    onClick={() => void listing.fetchNextPage()}
                  >
                    {loading ? <BusyLabel>Loading…</BusyLabel> : 'Load more'}
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </ConnectionDialogShell>
  )
}
