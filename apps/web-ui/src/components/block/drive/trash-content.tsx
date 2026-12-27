import { formatBytes } from '@cloudrive/shared/lib'
import { LoadingRows, BusyLabel, Button } from '@cloudrive/shared/ui'
import { IconFile, IconFolder } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'

import { AccountIdentity } from '@/components/layout/account-identity'
import { accountName } from '@/components/layout/account-name'
import PageHeader from '@/components/layout/page-header'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { entryKey } from '@/lib/api/services/types/s3'

import { useDriveActions } from './drive-actions'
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
  const listing = useInfiniteQuery(queries.drive.metadata(actions.wsId, account, 'trash'))
  const items = listing.data?.pages.flatMap((page) => page.data) ?? []
  const writable = actions.targets.some((target) => target.id === account)
  const partial = listing.data?.pages.some((page) => page.metadata.partial)
  const row =
    'flex flex-wrap items-center gap-3 px-3 py-2 text-sm @2xl:grid @2xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_6rem_7rem_6rem]'
  return (
    <div className="space-y-3">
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
                    <Icon className="size-5 shrink-0" />
                    <div className="min-w-0">
                      <p
                        className="text-base font-medium wrap-anywhere @2xl:truncate @2xl:text-sm"
                        title={item.name}
                      >
                        {item.name}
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
                    <Button
                      variant="outline"
                      disabled={actions.busy}
                      aria-label={`Restore ${item.name}`}
                      onClick={() => actions.run(restore)}
                    >
                      Restore
                    </Button>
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
    <div className="flex flex-col gap-5">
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
