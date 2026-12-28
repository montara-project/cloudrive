import { formatBytes } from '@cloudrive/shared/lib'
import { Checkbox, LoadingRows, BusyLabel, Button } from '@cloudrive/shared/ui'
import { IconFile, IconFolder } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { AccountIdentity } from '@/components/layout/account-identity'
import { accountName } from '@/components/layout/account-name'
import PageHeader from '@/components/layout/page-header'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { entryKey } from '@/lib/api/services/types/s3'

import { useDriveActions } from './drive-actions'
import { Files701Panel, useFiles701 } from './files701'
import { GoogleAccountPage } from './google-account-page'
import { useGoogleAccounts } from './google-accounts'
import { trashRestore } from './trash-restore'

function TrashItems({
  account,
  actions,
}: {
  account: string
  actions: ReturnType<typeof useDriveActions>
}) {
  const files = useFiles701(actions.wsId, '')
  const listing = useInfiniteQuery(queries.drive.metadata(actions.wsId, account, 'trash'))
  const items = listing.data?.pages.flatMap((page) => page.data) ?? []
  const writable = actions.targets.some((target) => target.id === account)
  const [checked, setChecked] = useState(new Set<string>())
  const selected = items.filter((e) => checked.has(e.id) && trashRestore(e, account, writable))
  const owner = 'role' in actions && actions.role === 'owner'
  const partial =
    listing.data?.pages.some((page) => page.metadata.partial) ||
    (!listing.hasNextPage && !!listing.data?.pages.at(-1)?.metadata.next_token) ||
    new Set(items.map((e) => e.id)).size !== items.length
  const row =
    'flex flex-wrap items-center gap-3 px-3 py-2 text-sm @2xl:grid @2xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_6rem_7rem_12rem]'
  return (
    <div className="space-y-3">
      <Files701Panel files={files} clearSelection={() => setChecked(new Set())} />
      {writable && !!items.length && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setChecked(new Set(items.map((e) => e.id)))}>
            Select loaded
          </Button>
          {selected.length > 0 && (
            <>
              <Button variant="ghost" onClick={() => setChecked(new Set())}>
                Clear selection
              </Button>
              <Button variant="outline" onClick={() => files.ask('restore', selected)}>
                Restore ({selected.length})
              </Button>
              {owner && (
                <Button variant="destructive" onClick={() => files.ask('delete', selected)}>
                  Delete permanently ({selected.length})
                </Button>
              )}
            </>
          )}
          {owner && (
            <Button
              variant="destructive"
              disabled={
                !!partial ||
                listing.hasNextPage ||
                listing.isFetching ||
                !listing.isSuccess ||
                items.some((e) => !trashRestore(e, account, writable))
              }
              onClick={() => files.ask('delete', items, undefined, true)}
            >
              Empty Trash
            </Button>
          )}
          {owner && listing.hasNextPage && (
            <p>Load all pages before emptying this account’s Trash.</p>
          )}
        </div>
      )}
      {listing.isLoading && <LoadingRows label="Loading items…" count={3} />}
      {listing.isError && (
        <p role="alert">
          Could not load Trash.{' '}
          <Button variant="outline" onClick={() => listing.refetch()}>
            Retry
          </Button>
        </p>
      )}
      {partial && <p role="alert">Google returned incomplete results.</p>}
      {listing.isSuccess && !partial && !items.length && !listing.hasNextPage && (
        <p>Trash is empty</p>
      )}
      {!!items.length && (
        <div className="@container divide-y rounded-xl border bg-card">
          <div className={row + ' @max-2xl:hidden text-muted-foreground'}>
            <span>Name</span>
            <span>Storage account</span>
            <span>Size</span>
            <span>Modified</span>
          </div>
          <ul className="divide-y">
            {items.map((item) => {
              const restore = trashRestore(item, account, writable)
              const Icon = item.type === 'folder' ? IconFolder : IconFile
              const size = item.type === 'folder' ? '—' : formatBytes(item.size)
              const modified = new Date(item.last_modified).toLocaleDateString()
              return (
                <li key={entryKey(item)} className={row}>
                  <div className="flex min-w-0 flex-1 @max-[22rem]:basis-full items-center gap-2">
                    {restore && (
                      <Checkbox
                        aria-label={'Select ' + item.name}
                        checked={checked.has(item.id)}
                        onCheckedChange={() => {
                          const next = new Set(checked)
                          if (!next.delete(item.id)) next.add(item.id)
                          setChecked(next)
                        }}
                      />
                    )}
                    <Icon className="size-5 shrink-0" />
                    <div className="min-w-0">
                      <p
                        className="text-base font-medium wrap-anywhere @2xl:truncate @2xl:text-sm"
                        title={item.name}
                      >
                        {item.prefix}
                        {item.name}
                        {item.shortcut ? ' (shortcut)' : ''}
                      </p>
                      <p className="break-all text-xs text-muted-foreground @2xl:hidden">
                        <AccountIdentity
                          name={
                            actions.names.get(account) ??
                            accountName(item.account_name, undefined, 'google_drive')
                          }
                          slug="google_drive"
                        />
                        · {size} · {modified}
                      </p>
                    </div>
                  </div>
                  <span className="truncate @max-2xl:hidden">
                    <AccountIdentity
                      name={
                        actions.names.get(account) ??
                        accountName(item.account_name, undefined, 'google_drive')
                      }
                      slug="google_drive"
                    />
                  </span>
                  <span className="@max-2xl:hidden">{size}</span>
                  <time className="@max-2xl:hidden" dateTime={item.last_modified}>
                    {modified}
                  </time>
                  {restore && (
                    <div className="flex gap-1 flex-wrap">
                      <Button
                        variant="outline"
                        disabled={actions.busy}
                        aria-label={`Restore ${item.name}`}
                        onClick={() => files.ask('restore', [item])}
                      >
                        Restore
                      </Button>
                      {owner && (
                        <Button
                          variant="ghost"
                          className="text-destructive"
                          aria-label={'Delete permanently ' + item.name}
                          onClick={() => files.ask('delete', [item])}
                        >
                          Delete
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {listing.hasNextPage && (
        <Button
          variant="outline"
          disabled={listing.isFetching}
          onClick={() => listing.fetchNextPage()}
        >
          {listing.isFetchingNextPage ? <BusyLabel>Loading…</BusyLabel> : 'Load more'}
        </Button>
      )}
    </div>
  )
}

export default function TrashContent() {
  const { wsId, isLoading } = useWorkspaceContext()
  const google = useGoogleAccounts(wsId)
  const actions = useDriveActions(wsId)
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Trash"
        description="Only Google Drive keeps a trash. Other storage deletes permanently."
      />
      {isLoading || google.loading ? (
        <LoadingRows label="Loading items…" count={3} />
      ) : !wsId ? (
        <p>No workspace selected</p>
      ) : google.failed ? (
        <p role="alert">Could not load Google accounts.</p>
      ) : !google.accounts.length ? (
        <p>No active Google Drive accounts.</p>
      ) : (
        <GoogleAccountPage key={wsId} google={google}>
          {(account) => (
            <section key={account.id} className="space-y-2">
              <h2 className="font-medium wrap-anywhere">
                <AccountIdentity wrap name={actions.names.get(account.id)!} slug="google_drive" />
              </h2>
              <TrashItems account={account.id} actions={actions} />
            </section>
          )}
        </GoogleAccountPage>
      )}
    </div>
  )
}
