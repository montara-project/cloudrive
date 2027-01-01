import { formatBytes, hrefToLocation } from '@cloudrive/shared/lib'
import { Checkbox, LoadingRows, Button } from '@cloudrive/shared/ui'
import {
  IconArrowDown,
  IconArrowUp,
  IconChevronRight,
  IconFolder,
  IconHistory,
  IconRestore,
  IconSearch,
  IconTrash,
  IconX,
} from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import googleDrive from '@/assets/googleDrive.svg'
import { PageEmpty, PageError } from '@/components/block/common/page-status'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { entryKey, type DriveEntry } from '@/lib/api/services/types/s3'

import type { useGoogleAccounts } from './google-accounts'

import { fileCategory } from '../dashboard/file-category'
import { useDriveActions } from './drive-actions'
import { uniqueEntries701 } from './files701'
import Confirmation from './files701-confirm'
import { Tools704 } from './tools704'
import {
  countLabel,
  locationName,
  reclaimable,
  Search,
  summary,
  TrashIcon,
  TrashSelect,
} from './trash-display'
import { trashRestore } from './trash-restore'

const logo = <img alt="" src={googleDrive} width="19" className="shrink-0" />
const primary = 'rounded-full bg-[#0078d4] font-bold text-white hover:bg-[#0069bf]'
const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

export function useTrash(ws: string, accounts: string[]) {
  return useInfiniteQuery(queries.drive.trash(ws, accounts))
}

export default function TrashItems({
  accounts,
  listing,
}: {
  accounts: ReturnType<typeof useGoogleAccounts>['accounts']
  listing: ReturnType<typeof useTrash>
}) {
  const { wsId, orgId } = useWorkspaceContext()
  const actions = useDriveActions(wsId)
  const { files } = actions
  // Emptying Trash and the link to its files need exactly one account.
  const only = accounts.length === 1 ? accounts[0] : undefined
  const nameOf = (id: string) => actions.names.get(id) || 'Google Drive'
  const name = only ? nameOf(only.id) : countLabel(accounts.length, 'account')
  const restorable = (e: DriveEntry) =>
    trashRestore(
      e,
      e.account_id,
      actions.targets.some((t) => t.id === e.account_id)
    )
  const owner = actions.role === 'owner'
  const [term, search] = useState('')
  const [type, setType] = useState('')
  const [sort, setSort] = useState('Last modified')
  const [checked, setChecked] = useState(new Set<string>())
  const [revisions, setRevisions] = useState<DriveEntry>()
  const raw = listing.data?.pages.flatMap((page) => page.data) ?? []
  const items = uniqueEntries701(raw, '')
  const failed = listing.data?.pages.flatMap((page) => page.failed) ?? []
  const partial =
    listing.data?.pages.some((page) => page.partial) ||
    failed.length > 0 ||
    raw.length !== items.length
  const category = (e: DriveEntry) =>
    e.type === 'folder' ? 'folder' : fileCategory(e.name, e.content_type)
  const visible = items
    .filter(
      (e) =>
        (!type || category(e) === type) &&
        [e.name, e.prefix].some((v) => v?.toLowerCase().includes(term.trim().toLowerCase()))
    )
    .sort((a, b) =>
      sort === 'Name'
        ? a.name.localeCompare(b.name)
        : sort === 'Size'
          ? b.size - a.size
          : sort === 'Smallest first'
            ? a.size - b.size
            : (sort === 'Oldest first' ? 1 : -1) *
              (Date.parse(a.last_modified) - Date.parse(b.last_modified))
    )
  const eligible = visible.filter((e) => restorable(e))
  const selected = eligible.filter((e) => checked.has(entryKey(e)))
  const clear = () => setChecked(new Set())
  const all = !!selected.length && selected.length === eligible.length
  const canEmpty =
    owner &&
    !partial &&
    !listing.hasNextPage &&
    !listing.isFetching &&
    listing.isSuccess &&
    items.every((e) => restorable(e))
  function trashAccount(entries: DriveEntry[]) {
    const ids = [...new Set(entries.map((e) => e.account_id))]
    if (ids.length > 1)
      return { name: countLabel(ids.length, 'Google account'), several: actions.names }
    return { name: nameOf(ids[0]), email: accounts.find((a) => a.id === ids[0])?.account_email }
  }
  const row =
    'grid grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-2 px-3 @2xl:grid-cols-[1.4rem_minmax(0,1.5fr)_minmax(0,1fr)_5rem_7rem_10rem] @2xl:gap-3 @2xl:px-4'
  const danger =
    'border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950'
  return (
    <section className="@container min-w-0 flex-1 rounded-2xl border">
      {files.request && (
        <Confirmation
          files={files}
          request={files.request}
          trashAccount={trashAccount(files.request.entries)}
          clearSelection={clear}
        />
      )}
      {revisions && (
        <Tools704
          wsId={wsId}
          entry={revisions}
          editable={false}
          trashed
          open
          onOpenChange={(open) => !open && setRevisions(undefined)}
        />
      )}
      <div className="flex flex-wrap items-center gap-3 p-4">
        <h2 className="flex min-w-0 items-center gap-2 text-lg font-extrabold">
          {logo}
          <span className="truncate">{name}</span>
          <IconChevronRight size={16} className="shrink-0" />
          Trash
        </h2>
        <span className="text-muted-foreground">
          {countLabel(visible.length)}
          {listing.hasNextPage ? ' loaded' : ''}
          {visible.length > 0 && ' · ' + reclaimable(visible)}
        </span>
        {only && owner && !selected.length && items.length > 0 && (
          <Button
            className={'ml-auto rounded-xl shadow-none ' + danger}
            variant="outline"
            disabled={!canEmpty || !!term.trim() || !!type}
            onClick={() => files.ask('delete', items, undefined, true)}
          >
            <IconTrash />
            Empty Trash
          </Button>
        )}
      </div>
      {listing.isLoading && <LoadingRows label="Loading items…" count={3} />}
      {listing.isError && (
        <PageError
          message="Could not load Trash."
          retry={() => void listing.refetch()}
          size="section"
        />
      )}
      {partial && (
        <p className="p-4" role="alert">
          {failed.length
            ? 'Could not load Trash of ' + failed.map(nameOf).join(', ') + '. Refresh to try again.'
            : 'Some items could not be verified.'}
          {only && ' Empty Trash is unavailable.'}
        </p>
      )}
      {listing.isSuccess && !partial && !listing.hasNextPage && !items.length && (
        <div className="flex flex-col items-center gap-3 px-4 py-12 @2xl:py-[12vh] text-center">
          <span className="grid size-20 place-items-center rounded-3xl bg-blue-50 text-primary dark:bg-blue-950">
            <IconTrash size={36} />
          </span>
          <h3 className="text-2xl font-black wrap-anywhere">
            {only ? name + '’s Trash is empty' : 'Trash is empty'}
          </h3>
          <p className="max-w-96 text-base text-muted-foreground">
            Files and folders moved to Trash in Google Drive will appear here.
          </p>
          {only && (
            <Button asChild variant="outline" className="mt-2 max-w-full rounded-full">
              <Link
                {...hrefToLocation(
                  '/drive?' + new URLSearchParams({ org: orgId, ws: wsId, account: only.id })
                )}
              >
                <IconFolder />
                <span className="truncate">Browse {name} files</span>
              </Link>
            </Button>
          )}
        </div>
      )}
      {!!items.length && (
        <>
          {selected.length ? (
            <div className="flex flex-wrap items-center gap-2 bg-blue-50 px-3 py-2 dark:bg-blue-950">
              <Button variant="ghost" aria-label="Clear selection" size="icon" onClick={clear}>
                <IconX />
              </Button>
              <strong>{selected.length} selected</strong>
              <span className="mr-auto text-[13px] text-muted-foreground">
                {summary(selected, true)}
              </span>
              {owner && (
                <Button
                  variant="outline"
                  className={danger}
                  onClick={() => files.ask('delete', selected)}
                >
                  Delete permanently
                </Button>
              )}
              <Button className={primary} onClick={() => files.ask('restore', selected)}>
                <IconRestore />
                Restore {selected.length} selected
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 px-4 pb-4">
              <div className="w-full @xl:w-[36%]">
                <Search
                  value={term}
                  onChange={search}
                  label={only ? 'Search ' + name + '’s Trash' : 'Search Trash'}
                />
              </div>
              <TrashSelect
                label="File type"
                value={type}
                change={setType}
                options={Array.from(new Set(['', ...items.map(category), type]))}
              />
              <TrashSelect
                label="Sort by"
                value={sort}
                change={setSort}
                options={['Last modified', 'Oldest first', 'Name', 'Size', 'Smallest first']}
              />
            </div>
          )}
          <div
            className={
              row + ' min-h-10 bg-muted/50 text-[13px] font-semibold text-muted-foreground'
            }
          >
            <Checkbox
              className="size-4 rounded-[4px] border-blue-200 dark:border-muted-foreground"
              aria-label="Select visible items"
              disabled={!eligible.length}
              checked={all || (selected.length ? 'indeterminate' : false)}
              onCheckedChange={() =>
                all ? clear() : setChecked(new Set(eligible.map((e) => entryKey(e))))
              }
            />
            <span>Name</span>
            <span className="@max-2xl:hidden">Original location</span>
            <span className="text-right @max-2xl:hidden">Size</span>
            <span className="@max-2xl:hidden">
              Modified{' '}
              {sort === 'Last modified' ? (
                <IconArrowDown className="inline text-primary" size={14} />
              ) : sort === 'Oldest first' ? (
                <IconArrowUp className="inline text-primary" size={14} />
              ) : null}
            </span>
            <span className="text-right">Actions</span>
          </div>
          {!visible.length && (
            <PageEmpty icon={IconSearch} message="No matching items" size="section" />
          )}
          <ul>
            {visible.map((item) => {
              const allowed = !!restorable(item)
              const active = allowed && checked.has(entryKey(item))
              const modified =
                item.last_modified?.startsWith('0001-') ||
                !Number.isFinite(Date.parse(item.last_modified))
                  ? '—'
                  : date.format(new Date(item.last_modified))
              const size = item.type === 'folder' ? '—' : formatBytes(item.size)
              return (
                <li
                  key={entryKey(item)}
                  className={
                    row +
                    ' min-h-[50px] border-t py-2 hover:bg-blue-50/60 dark:hover:bg-muted ' +
                    (active ? 'bg-blue-50 dark:bg-blue-950' : '')
                  }
                >
                  <Checkbox
                    className="size-4 rounded-[4px] border-blue-200 dark:border-muted-foreground"
                    aria-label={'Select ' + item.name}
                    disabled={!allowed}
                    checked={active}
                    onCheckedChange={(value) => {
                      const next = new Set(checked)
                      if (value) next.add(entryKey(item))
                      else next.delete(entryKey(item))
                      setChecked(next)
                    }}
                  />
                  <div className="flex min-w-0 items-center gap-2">
                    <TrashIcon item={item} />
                    <div className="min-w-0">
                      <p title={item.name} className="truncate font-bold">
                        {item.name}
                      </p>
                      {item.shortcut && (
                        <span className="rounded bg-muted px-1 text-xs">Shortcut</span>
                      )}
                      <p className="truncate text-xs text-muted-foreground @2xl:hidden">
                        {locationName(item)} · {size} · {modified}
                      </p>
                      {!only && (
                        <p className="truncate text-xs text-muted-foreground">
                          {nameOf(item.account_id)}
                        </p>
                      )}
                    </div>
                  </div>
                  <span
                    title={locationName(item)}
                    className="truncate text-[13px] text-muted-foreground @max-2xl:hidden"
                  >
                    <IconFolder size={16} className="inline" /> {locationName(item)}
                  </span>
                  <span className="text-right text-[13px] text-muted-foreground @max-2xl:hidden">
                    {size}
                  </span>
                  <time className="text-[13px] text-muted-foreground @max-2xl:hidden">
                    {modified}
                  </time>
                  <div className="flex justify-end">
                    {item.type === 'file' && !item.shortcut && !item.unlinked && (
                      <Button
                        variant="ghost"
                        className="size-8 text-muted-foreground hover:text-primary"
                        aria-label={'Revisions of ' + item.name}
                        title="Revisions"
                        onClick={() => setRevisions(item)}
                      >
                        <IconHistory />
                      </Button>
                    )}
                    {allowed && (
                      <>
                        <Button
                          variant="ghost"
                          className="h-8 px-2 text-[13px] hover:bg-blue-100 hover:text-blue-700 dark:hover:bg-blue-950 dark:hover:text-blue-300"
                          aria-label={'Restore ' + item.name}
                          onClick={() => files.ask('restore', [item])}
                        >
                          <IconRestore />
                          <span className="@max-md:hidden">Restore</span>
                        </Button>
                        {owner && (
                          <Button
                            variant="ghost"
                            className="size-8 text-muted-foreground hover:text-red-600 dark:hover:text-red-400"
                            aria-label={'Delete permanently ' + item.name}
                            onClick={() => files.ask('delete', [item])}
                          >
                            <IconTrash />
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </>
      )}
      {listing.hasNextPage && (
        <div className="space-y-2 p-4">
          {only && owner && <p>Load all pages before emptying this account’s Trash.</p>}
          <Button
            variant="outline"
            disabled={listing.isFetching}
            onClick={() => listing.fetchNextPage()}
          >
            Load more
          </Button>
        </div>
      )}
    </section>
  )
}
