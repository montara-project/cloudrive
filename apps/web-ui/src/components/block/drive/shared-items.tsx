import { formatBytes } from '@cloudrive/shared/lib'
import { Button, LoadingRows } from '@cloudrive/shared/ui'
import {
  IconArrowDown,
  IconArrowUp,
  IconChevronDown,
  IconCloud,
  IconExternalLink,
  IconFile,
  IconUser,
} from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import { PageEmpty, PageError } from '@/components/block/common/page-status'
import { queries } from '@/lib/api/queries'

import type { useGoogleAccounts } from './google-accounts'

import { fileCategory } from '../dashboard/file-category'
import { formatRelTime } from '../settings/s3-parts'
import { AccessButton703, GoogleIcon, googleLink } from './access703'
import { useAccessRole703 } from './access703-drives'
import { categoryDay } from './drive-display'
import { GoogleReadLink } from './google-read-link'
import {
  GoogleAccount,
  Choice,
  Initials,
  listHeader,
  Search,
  SortMenu,
  useSharedSort,
} from './shared-controls'
import { ShortcutIcon } from './shortcut-icon'

const columns =
  '@min-[58rem]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.1fr)_80px_138px_174px]'
const category = (f: DriveEntry) =>
  f.type === 'folder' ? 'folder' : fileCategory(f.name, f.content_type)
const ownerName = (f: DriveEntry) => f.owner || 'Unknown owner'

export function SharedItems({
  wsId,
  google,
}: {
  wsId: string
  google: ReturnType<typeof useGoogleAccounts>
}) {
  const { editable } = useAccessRole703()
  const accounts = google.accounts.filter(
    (a) => !a.settings?.root_folder_id || a.settings.root_folder_id === 'root'
  )
  const listing = useQuery(
    queries.drive.shared(
      wsId,
      accounts.map((a) => a.id)
    )
  )
  const [search, setSearch] = useState('')
  const [account, setAccount] = useState('')
  const [type, setType] = useState('')
  const [owner, setOwner] = useState('')
  const [limit, setLimit] = useState(14)
  const sort = useSharedSort('modified')
  const items = listing.data?.entries ?? []
  const owners = [...new Set(items.map(ownerName))].sort()
  const types = [...new Set(items.map(category))].sort()
  const term = search.trim().toLowerCase()
  const rows = items
    .filter(
      (f) =>
        (!account || account === f.account_id) &&
        (!type || type === category(f)) &&
        (!owner || owner === ownerName(f)) &&
        f.name.toLowerCase().includes(term)
    )
    .sort((a, b) => {
      const diff =
        sort.field === 'modified'
          ? Date.parse(a.last_modified) - Date.parse(b.last_modified)
          : sort.field === 'size'
            ? a.size - b.size
            : a.name.localeCompare(b.name)
      return (
        (sort.asc ? diff : -diff) ||
        a.name.localeCompare(b.name) ||
        a.account_id.localeCompare(b.account_id)
      )
    })
  const visible = rows.slice(0, limit)
  const Arrow = sort.asc ? IconArrowUp : IconArrowDown
  const change = (setter: (v: string) => void) => (v: string) => {
    setter(v)
    setLimit(14)
  }
  if (!accounts.length)
    return <p>Shared items are unavailable for accounts restricted to a folder.</p>
  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5 @max-[26rem]:grid @max-[26rem]:grid-cols-2">
        <Search
          label="Search shared files and folders"
          value={search}
          change={change(setSearch)}
          className="col-span-2 flex-[1_1_260px] max-w-[345px] @max-[58rem]:basis-full @max-[58rem]:max-w-none"
        />
        <Choice
          label="Accounts"
          icon={IconCloud}
          value={account}
          change={change(setAccount)}
          options={
            new Map([
              ['', 'All accounts'],
              ...accounts.map((a) => [a.id, google.names.get(a.id)!] as const),
            ])
          }
        />
        <Choice
          label="File type"
          icon={IconFile}
          value={type}
          change={change(setType)}
          options={
            new Map([
              ['', 'File type'],
              ...types.map(
                (t) => [t, t === 'pdf' ? 'PDF' : t[0].toUpperCase() + t.slice(1)] as const
              ),
            ])
          }
        />
        <Choice
          label="Owners"
          icon={IconUser}
          value={owner}
          change={change(setOwner)}
          options={new Map([['', 'All owners'], ...owners.map((o) => [o, o] as const)])}
        />
        <div className="ml-auto max-w-full @max-[26rem]:w-full @max-[26rem]:[&>button]:w-full @max-[22rem]:[&_svg:last-child]:hidden">
          <SortMenu
            sort={sort}
            options={{ modified: 'Last modified', name: 'Name', size: 'Size' }}
          />
        </div>
      </div>
      {accounts.length < google.accounts.length && (
        <p className="text-muted-foreground">Accounts restricted to a folder are excluded.</p>
      )}
      {listing.isLoading ? (
        <LoadingRows label="Loading shared items…" count={8} />
      ) : listing.isError ? (
        <PageError message="Could not load shared items." retry={() => void listing.refetch()} />
      ) : (
        <>
          {listing.data?.partial && (
            <p role="alert">
              Some Google results are unavailable. Check account access and refresh.
            </p>
          )}
          <div className="rounded-[15px] border">
            <div
              className={listHeader + ' hidden @min-[58rem]:grid gap-3 rounded-t-[14px] ' + columns}
            >
              {Object.entries({
                name: 'Name',
                account: 'Shared with',
                owner: 'Owner',
                size: 'Size',
                modified: 'Modified',
                actions: 'Actions',
              }).map(([key, name]) =>
                ['name', 'size', 'modified'].includes(key) ? (
                  <button
                    key={key}
                    className={
                      'flex items-center gap-1 hover:text-primary ' +
                      (key === 'size' ? 'justify-end pr-3' : '')
                    }
                    onClick={() => sort.change(key)}
                  >
                    {name}
                    {sort.field === key && (
                      <Arrow
                        className="size-4 text-primary"
                        aria-label={sort.asc ? 'Ascending' : 'Descending'}
                      />
                    )}
                  </button>
                ) : (
                  <span key={key} className={key === 'actions' ? 'text-right' : ''}>
                    {name}
                  </span>
                )
              )}
            </div>
            <ul className="divide-y">
              {visible.map((f, index) => {
                const name = google.names.get(f.account_id) ?? f.account_name
                const day = categoryDay(f.last_modified)
                return (
                  <li
                    key={f.account_id + ':' + f.id}
                    className={
                      'grid items-center gap-x-3 gap-y-2 min-h-12 px-4 py-1.5 text-muted-foreground hover:bg-primary/5 focus-within:bg-primary/5 @max-[58rem]:grid-cols-[minmax(0,1fr)_auto] @max-[58rem]:p-3 ' +
                      columns
                    }
                  >
                    <div className="flex min-w-0 items-center gap-2.5 text-foreground [&_a]:font-bold @max-[58rem]:col-span-2">
                      <ShortcutIcon shortcut={f.shortcut}>
                        <GoogleIcon
                          name={f.name}
                          folder={f.type === 'folder'}
                          mime={f.content_type}
                        />
                      </ShortcutIcon>
                      <GoogleReadLink entry={f} shared />
                    </div>
                    <GoogleAccount name={name} />
                    <span className="flex items-center gap-2 wrap-anywhere @max-[58rem]:row-start-3 @max-[58rem]:col-start-1">
                      <Initials name={ownerName(f)} small />
                      {ownerName(f)}
                    </span>
                    <span className="text-right tabular-nums @min-[58rem]:pr-3 @max-[58rem]:row-start-2 @max-[58rem]:col-start-2">
                      {f.type === 'folder' || f.shortcut ? '—' : formatBytes(f.size)}
                    </span>
                    <time
                      dateTime={f.last_modified}
                      title={new Date(f.last_modified).toLocaleString()}
                      className="tabular-nums @max-[58rem]:text-right @max-[58rem]:row-start-3 @max-[58rem]:col-start-2"
                    >
                      {day === 'Today' ? formatRelTime(f.last_modified) : day}
                    </time>
                    <div className="flex items-center justify-end gap-1 @max-[58rem]:col-span-2">
                      {editable && f.id && (
                        <AccessButton703
                          wsId={wsId}
                          account={f.account_id}
                          id={f.id}
                          entries={visible}
                          index={index}
                          names={google.names}
                        />
                      )}
                      <Button
                        asChild
                        size="icon"
                        variant="ghost"
                        className="core-action"
                        title="Open in Google Drive"
                      >
                        <a
                          aria-label={'Open ' + f.name + ' in Google Drive'}
                          href={googleLink(f.id)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <IconExternalLink />
                        </a>
                      </Button>
                    </div>
                  </li>
                )
              })}
            </ul>
            {!rows.length && !listing.data?.partial && (
              <PageEmpty
                message={
                  items.length
                    ? 'No items match these filters.'
                    : 'No items shared with these accounts.'
                }
                size="section"
              />
            )}
            {rows.length > limit && (
              <div className="flex min-h-14 items-center justify-center border-t">
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-[10px] border-border font-bold shadow-none max-md:h-11"
                  onClick={() => setLimit(limit + 14)}
                >
                  Load more shared items
                  <IconChevronDown />
                </Button>
              </div>
            )}
          </div>
        </>
      )}
    </>
  )
}
